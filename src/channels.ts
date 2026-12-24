// Per-word pen traces for the polygraph page. Each value is a real model
// contribution (TF-IDF weight times coefficient) after the prefix ending at
// that word. Nothing here changes the score.
import { score, vectorize, type Model } from "./model";
import { tokenSpans, type TokenSpan } from "./evidence";
import { normalizeInput } from "./normalize";
import {
  CURRENCY_TOKEN,
  LONG_NUMBER_TOKEN,
  SHORT_URL_TOKEN,
  URL_TOKEN,
} from "./tokenizer";

export type PenId = "wording" | "links" | "pairs";

export interface PenStep {
  index: number;
  token: string;
  surface: string;
  start: number;
  end: number;
  wording: number;
  links: number;
  pairs: number;
  wordingDelta: number;
  linksDelta: number;
  pairsDelta: number;
  probability: number;
}

const LINK_TOKENS = new Set([URL_TOKEN, SHORT_URL_TOKEN, CURRENCY_TOKEN, LONG_NUMBER_TOKEN]);

function groupOf(term: string): PenId {
  if (term.includes(" ")) return "pairs";
  if (LINK_TOKENS.has(term)) return "links";
  return "wording";
}

function prefixText(normalized: string, spans: TokenSpan[], n: number): string {
  if (n <= 0) return "";
  return normalized.slice(0, spans[n - 1]!.end);
}

/** Running pen positions after each token, plus the jump caused by that token. */
export function penTrace(model: Model, text: string, normalize = true): PenStep[] {
  const prepared = normalize ? normalizeInput(text) : text.toLowerCase();
  const spans = tokenSpans(text, normalize);
  // When un-normalised text is heavily disguised with homoglyphs/zero-width chars,
  // still produce readable word steps for display while scoring the real plain prefix.
  if (!normalize && spans.length === 0 && text.trim().length > 0) {
    const words = text.trim().split(/\s+/);
    const baseProb = score(model, text, false).probability;
    return words.map((w, i) => ({
      index: i,
      token: "",
      surface: w.replace(/[\u200B-\u200F\uFEFF]/g, ""),
      start: 0,
      end: 0,
      wording: 0,
      links: 0,
      pairs: 0,
      wordingDelta: 0,
      linksDelta: 0,
      pairsDelta: 0,
      probability: baseProb,
    }));
  }
  if (!normalize) {
    // Group plain trace by whitespace words so the paper shows the full message words
    // and their real (near-flat) plain-model deltas rather than chopped ASCII fragments.
    const wordMatches = [...text.matchAll(/\S+/g)];
    const steps: PenStep[] = [];
    let prev = { wording: 0, links: 0, pairs: 0 };
    for (let i = 0; i < wordMatches.length; i++) {
      const m = wordMatches[i]!;
      const end = (m.index ?? 0) + m[0].length;
      const prefix = text.slice(0, end);
      const vec = vectorize(model, prefix, false);
      const groups = { wording: 0, links: 0, pairs: 0 };
      for (const [idx, w] of vec) {
        const term = model.raw.vocabulary[idx]!;
        groups[groupOf(term)] += w * model.raw.coef[idx]!;
      }
      const scored = score(model, prefix, false);
      const surface = m[0].replace(/[\u200B-\u200F\uFEFF]/g, "").replace(/^[^a-zA-Z0-9£$€\u0400-\u04FF]+|[^a-zA-Z0-9£$€\u0400-\u04FF]+$/g, "") || m[0];
      steps.push({
        index: i,
        token: surface.toLowerCase(),
        surface,
        start: m.index ?? 0,
        end,
        wording: groups.wording,
        links: groups.links,
        pairs: groups.pairs,
        wordingDelta: groups.wording - prev.wording,
        linksDelta: groups.links - prev.links,
        pairsDelta: groups.pairs - prev.pairs,
        probability: scored.probability,
      });
      prev = groups;
    }
    return steps;
  }
  const steps: PenStep[] = [];
  let prev = { wording: 0, links: 0, pairs: 0 };
  for (let i = 0; i < spans.length; i++) {
    const prefix = prefixText(prepared, spans, i + 1);
    const vec = vectorize(model, prefix, true);
    const groups = { wording: 0, links: 0, pairs: 0 };
    for (const [idx, w] of vec) {
      const term = model.raw.vocabulary[idx]!;
      groups[groupOf(term)] += w * model.raw.coef[idx]!;
    }
    const scored = score(model, prefix, true);
    const span = spans[i]!;
    steps.push({
      index: i,
      token: span.token,
      surface: prepared.slice(span.start, span.end),
      start: span.start,
      end: span.end,
      wording: groups.wording,
      links: groups.links,
      pairs: groups.pairs,
      wordingDelta: groups.wording - prev.wording,
      linksDelta: groups.links - prev.links,
      pairsDelta: groups.pairs - prev.pairs,
      probability: scored.probability,
    });
    prev = groups;
  }
  return steps;
}

export function strongestSpike(steps: PenStep[]): PenStep | null {
  if (steps.length === 0) return null;
  return steps.reduce((best, s) => {
    const mag = Math.abs(s.wordingDelta) + Math.abs(s.linksDelta) + Math.abs(s.pairsDelta);
    const bestMag = Math.abs(best.wordingDelta) + Math.abs(best.linksDelta) + Math.abs(best.pairsDelta);
    return mag > bestMag ? s : best;
  });
}
