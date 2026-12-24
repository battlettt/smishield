import { describe, expect, it } from "vitest";
import { normalizeInput } from "../src/normalize";
import { tokenize } from "../src/tokenizer";
import { score } from "../src/model";
import { readJson, shippedModel } from "./helpers";

const model = shippedModel();
const fixture = readJson<{ cases: { text: string; tokens: string[] }[] }>("tests/fixtures/parity.json");

describe("normalizeInput", () => {
  it("leaves every held-out parity message unchanged apart from lowercasing", () => {
    for (const c of fixture.cases) {
      expect(normalizeInput(c.text), c.text).toBe(c.text.toLowerCase());
      expect(tokenize(c.text)).toEqual(c.tokens);
    }
  });

  it("strips zero-width characters", () => {
    expect(normalizeInput("fr\u200bee prize")).toBe("free prize");
    expect(tokenize("fr\u200bee prize")).toEqual(["free", "prize"]);
  });

  it("folds look-alike Cyrillic letters", () => {
    expect(normalizeInput("fr\u0435\u0435 prize")).toBe("free prize");
  });

  it("collapses spaced-out words of four or more letters", () => {
    expect(normalizeInput("c l a i m your prize")).toBe("claim your prize");
  });

  it("restores obfuscated links", () => {
    expect(normalizeInput("see hxxp://bit[.]ly/x now")).toBe("see http://bit.ly/x now");
  });

  it("leaves ordinary mixed tokens alone at the character stage", () => {
    expect(tokenize("150p per msg")).toEqual(["150p", "per", "msg"]);
    expect(tokenize("see you 2nite")).toEqual(["see", "you", "2nite"]);
    expect(tokenize("FREE for 1st week")).toEqual(["free", "for", "1st", "week"]);
  });

  it("maps unknown leetspeak onto vocabulary terms when scoring", () => {
    const clean = score(model, "you won a free prize");
    const leet = score(model, "you won a fr33 prize");
    expect(leet.probability).toBeCloseTo(clean.probability, 9);
  });

  it("lets the shipped model catch a zero-width spam rewrite", () => {
    const clean = "URGENT! You have won a £800 prize GUARANTEED. Call 09050003091";
    const hidden = [...clean].join("\u200b");
    expect(score(model, hidden).label).toBe(score(model, clean).label);
  });
});
