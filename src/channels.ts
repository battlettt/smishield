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
export function penTrace(model: Model, text: string): PenStep[] {
  const normalized = normalizeInput(text);
  const spans = tokenSpans(text);
  const steps: PenStep[] = [];
  let prev = { wording: 0, links: 0, pairs: 0 };
  for (let i = 0; i < spans.length; i++) {
    const prefix = prefixText(normalized, spans, i + 1);
    const vec = vectorize(model, prefix);
    const groups = { wording: 0, links: 0, pairs: 0 };
    for (const [idx, w] of vec) {
      const term = model.raw.vocabulary[idx]!;
      groups[groupOf(term)] += w * model.raw.coef[idx]!;
    }
    const scored = score(model, prefix);
    const span = spans[i]!;
    steps.push({
      index: i,
      token: span.token,
      surface: normalized.slice(span.start, span.end),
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
