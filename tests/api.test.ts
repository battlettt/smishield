import { describe, expect, it } from "vitest";
import {
  classify,
  defaultModelPath,
  loadModel,
  scoreMessage,
} from "../src/api";
import { readJson } from "./helpers";

describe("programmatic Node/TypeScript API (src/api.ts)", () => {
  it("loads and caches the bundled docs/model.json by default", () => {
    const m1 = loadModel();
    const m2 = loadModel();
    expect(m1).toBe(m2);
    expect(m1.raw.vocabulary.length).toBe(3000);
    expect(defaultModelPath()).toMatch(/docs[\\/]model\.json$/);
  });

  it("loads a model from an explicit file path, URL, or parsed object", () => {
    const fromPath = loadModel(defaultModelPath());
    const fromUrl = loadModel(new URL("../docs/model.json", import.meta.url));
    const fromObject = loadModel(readJson("docs/model.json"));

    expect(fromPath.raw.vocabulary.length).toBe(3000);
    expect(fromUrl.raw.vocabulary.length).toBe(3000);
    expect(fromObject.raw.vocabulary.length).toBe(3000);
  });

  it("scores obvious spam and ham messages with scoreMessage", () => {
    const spam = scoreMessage(
      "URGENT! We are trying to contact U. Todays draw shows that you have won a £800 prize GUARANTEED. Call 09050003091 from land line.",
    );
    expect(spam.isSpam).toBe(true);
    expect(spam.label).toBe("spam");
    expect(spam.probability).toBeGreaterThan(0.95);

    const ham = scoreMessage("Hey, are we still ok for dinner tonight? I will bring the wine.");
    expect(ham.isSpam).toBe(false);
    expect(ham.label).toBe("ham");
    expect(ham.probability).toBeLessThan(0.1);
  });

  it("supports custom decision thresholds in scoreMessage and classify", () => {
    const text = "Hey, are we still ok for dinner tonight?";
    const base = scoreMessage(text);
    expect(base.isSpam).toBe(false);

    const ultraStrict = classify(text, { threshold: 0.0001 });
    expect(ultraStrict.isSpam).toBe(true);
    expect(ultraStrict.verdict).toBe("likely_spam");
    expect(ultraStrict.threshold).toBe(0.0001);

    expect(() => scoreMessage(text, { threshold: -0.1 })).toThrow(RangeError);
    expect(() => scoreMessage(text, { threshold: 1.5 })).toThrow(RangeError);
    expect(() => scoreMessage(text, { threshold: Number.NaN })).toThrow(RangeError);
  });

  it("returns structured verdict, signals, terms, and summary from classify", () => {
    const result = classify(
      "URGENT! Claim your £500 voucher now at https://bit.ly/3Pq9xZ",
      { sender: "80086" },
    );

    expect(result.verdict).toBe("likely_spam");
    expect(result.label).toBe("spam");
    expect(result.isSpam).toBe(true);
    expect(result.confidenceFormatted).toMatch(/%$/);
    expect(result.summary).toContain("Likely spam/smishing");
    const ids = result.signals.map((s) => s.id);
    expect(ids).toContain("shortened-url");
    expect(ids).toContain("urgency");
    expect(ids).toContain("prize-money");
    expect(ids).toContain("suspicious-sender");
    expect(result.spamTerms.length).toBeGreaterThan(0);
  });

  it("compiled dist/api.js exports loadModel, scoreMessage, and classify", async () => {
    const distUrl = new URL("../dist/api.js", import.meta.url).href;
    const mod = (await import(distUrl)) as typeof import("../src/api");
    const res = mod.classify("Free entry in 2 a wkly comp to win FA Cup final tkts. Text FA to 87121");
    expect(res.isSpam).toBe(true);
    expect(res.verdict).toBe("likely_spam");
  });
});
