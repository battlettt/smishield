// Presentation helpers for the "lie detector" page. Nothing here changes the score:
// the trace re-scores prefixes of the message with the same model, and the marks
// point at the exact characters behind the model's strongest features.
import { score, type FeatureContribution, type Model } from "./model";
import { normalizeInput } from "./normalize";
import {
  CURRENCY_TOKEN,
  LONG_NUMBER_MIN_DIGITS,
  LONG_NUMBER_TOKEN,
  SHORT_URL_TOKEN,
  TOKEN_SOURCE,
  URL_TOKEN,
  isShortenerDomain,
  urlDomain,
} from "./tokenizer";

/** A model token together with the characters of the message it came from. */
export interface TokenSpan {
  token: string;
  start: number;
  end: number;
}

/** Same tokens as tokenize(), in the same order, with their character spans.
 *  Spans index into normalizeInput(text) (or raw lowercased text when normalize=false). */
export function tokenSpans(text: string, normalize = true): TokenSpan[] {
  const spans: TokenSpan[] = [];
  const prepared = normalize ? normalizeInput(text) : text.toLowerCase();
  const re = new RegExp(TOKEN_SOURCE, "g");
  for (const m of prepared.matchAll(re)) {
    const [whole, url, currency, word] = m;
    const start = m.index ?? 0;
    const end = start + whole.length;
    if (url !== undefined) {
      spans.push({ token: URL_TOKEN, start, end });
      if (isShortenerDomain(urlDomain(url))) spans.push({ token: SHORT_URL_TOKEN, start, end });
    } else if (currency !== undefined) {
      spans.push({ token: CURRENCY_TOKEN, start, end });
    } else if (word !== undefined) {
      const long = /^[0-9]+$/.test(word) && word.length >= LONG_NUMBER_MIN_DIGITS;
      spans.push({ token: long ? LONG_NUMBER_TOKEN : word, start, end });
    }
  }
  return spans;
}

export type MarkKind = "spam" | "ham";

/** A stretch of the message to mark up, tied to one exhibit in the evidence list. */
export interface Mark {
  start: number;
  end: number;
  kind: MarkKind;
  exhibit: number; // 1-based position in its list (spam terms or ham terms)
  term: string;
  contribution: number;
  link: boolean; // a URL or other long token: underline rather than circle
}

/** Finds where each listed term occurs in the message. Spam terms win over ham terms,
 *  and earlier (stronger) terms win over later ones when they share characters. */
export function evidenceMarks(
  text: string,
  spamTerms: readonly FeatureContribution[],
  hamTerms: readonly FeatureContribution[],
): Mark[] {
  const spans = tokenSpans(text);
  const taken = new Map<number, Mark>(); // keyed by span start
  const claim = (s: TokenSpan, kind: MarkKind, exhibit: number, t: FeatureContribution) => {
    if (taken.has(s.start)) return;
    const link = s.token === URL_TOKEN || s.token === SHORT_URL_TOKEN || s.end - s.start > 16;
    taken.set(s.start, {
      start: s.start, end: s.end, kind, exhibit, term: t.term, contribution: t.contribution, link,
    });
  };
  const place = (terms: readonly FeatureContribution[], kind: MarkKind) => {
    terms.forEach((t, k) => {
      const parts = t.term.split(" ");
      for (let i = 0; i < spans.length; i++) {
        if (parts.length === 1) {
          if (spans[i]!.token === parts[0]) claim(spans[i]!, kind, k + 1, t);
        } else if (i + 1 < spans.length && spans[i]!.token === parts[0] && spans[i + 1]!.token === parts[1]) {
          claim(spans[i]!, kind, k + 1, t);
          claim(spans[i + 1]!, kind, k + 1, t);
        }
      }
    });
  };
  place(spamTerms, "spam");
  place(hamTerms, "ham");
  return [...taken.values()].sort((a, b) => a.start - b.start);
}

export interface TracePoint {
  tokens: number; // how many tokens the model had read
  probability: number; // P(spam) of the message up to that point
}

/** The model's P(spam) as it reads the message token by token. The first point is the
 *  empty message (the model's prior); the last point is the score of the whole message. */
export function suspicionTrace(model: Model, text: string, maxPoints = 160): TracePoint[] {
  const lower = normalizeInput(text);
  const spans = tokenSpans(text);
  // Prefixes are cut at token ends, so a shortener's two tokens share one cut point.
  const cuts: number[] = [];
  spans.forEach((s, i) => {
    if (i + 1 < spans.length && spans[i + 1]!.start === s.start) return;
    cuts.push(i + 1);
  });
  const step = Math.max(1, Math.ceil(cuts.length / (maxPoints - 1)));
  const picked = cuts.filter((_, i) => i % step === 0 || i === cuts.length - 1);
  const points: TracePoint[] = [{ tokens: 0, probability: score(model, "").probability }];
  for (const n of picked) {
    const end = spans[n - 1]!.end;
    const p = n === spans.length ? score(model, text).probability : score(model, lower.slice(0, end)).probability;
    points.push({ tokens: n, probability: p });
  }
  return points;
}
