import { describe, expect, it } from "vitest";
import { evidenceMarks, suspicionTrace, tokenSpans } from "../src/evidence";
import { score } from "../src/model";
import { normalizeInput } from "../src/normalize";
import { explain } from "../src/signals";
import { tokenize } from "../src/tokenizer";
import { shippedModel } from "./helpers";

const model = shippedModel();
const SMISH =
  "USPS: Your package is on hold due to an unpaid shipping fee. Act now, limited time: https://bit.ly/3Pq9xZ";
const PRIZE =
  "URGENT! We are trying to contact U. Todays draw shows that you have won a £800 prize GUARANTEED. Call 09050003091 from land line. Claim C52. Valid 12hrs only";

describe("tokenSpans", () => {
  it("yields exactly the tokenizer's tokens, with spans that point at them", () => {
    for (const text of [SMISH, PRIZE, "Hey, dinner at 8? www.example.com £5"]) {
      const spans = tokenSpans(text);
      expect(spans.map((s) => s.token)).toEqual(tokenize(text));
      const lower = normalizeInput(text);
      for (const s of spans) {
        if (!s.token.startsWith("__")) expect(lower.slice(s.start, s.end)).toBe(s.token);
      }
    }
  });
});

describe("evidenceMarks", () => {
  it("marks the characters behind the strongest spam features", () => {
    const e = explain(model, PRIZE);
    const marks = evidenceMarks(PRIZE, e.spamTerms, e.hamTerms);
    const spam = marks.filter((m) => m.kind === "spam");
    expect(spam.length).toBeGreaterThan(0);
    for (const m of spam) {
      expect(m.exhibit).toBeGreaterThanOrEqual(1);
      expect(m.exhibit).toBeLessThanOrEqual(e.spamTerms.length);
      expect(m.contribution).toBeGreaterThan(0);
    }
    // No two marks overlap.
    for (let i = 1; i < marks.length; i++) expect(marks[i]!.start).toBeGreaterThanOrEqual(marks[i - 1]!.end);
  });

  it("underlines a shortened link instead of circling it", () => {
    const e = explain(model, SMISH);
    const link = evidenceMarks(SMISH, e.spamTerms, e.hamTerms).find((m) => m.link);
    if (link) expect(SMISH.slice(link.start, link.end).toLowerCase()).toContain("bit.ly");
  });
});

describe("suspicionTrace", () => {
  it("starts at the model's prior and settles on the full message score", () => {
    const trace = suspicionTrace(model, PRIZE);
    expect(trace[0]!.tokens).toBe(0);
    expect(trace[0]!.probability).toBeCloseTo(score(model, "").probability, 12);
    expect(trace[trace.length - 1]!.probability).toBeCloseTo(score(model, PRIZE).probability, 12);
    expect(trace[trace.length - 1]!.tokens).toBe(tokenize(PRIZE).length);
  });

  it("caps the number of points for very long messages", () => {
    const long = Array.from({ length: 600 }, (_, i) => `word${i}`).join(" ");
    const trace = suspicionTrace(model, long, 160);
    expect(trace.length).toBeLessThanOrEqual(161);
    expect(trace[trace.length - 1]!.tokens).toBe(600);
  });
});
