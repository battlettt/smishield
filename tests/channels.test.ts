import { describe, expect, it } from "vitest";
import { penTrace, strongestSpike } from "../src/channels";
import { score } from "../src/model";
import { shippedModel } from "./helpers";

const model = shippedModel();
const PRIZE =
  "URGENT! We are trying to contact U. Todays draw shows that you have won a £800 prize GUARANTEED. Call 09050003091 from land line. Claim C52. Valid 12hrs only";

describe("penTrace", () => {
  it("ends at the same probability as a full-message score", () => {
    const steps = penTrace(model, PRIZE);
    expect(steps.length).toBeGreaterThan(5);
    expect(steps[steps.length - 1]!.probability).toBeCloseTo(score(model, PRIZE).probability, 9);
  });

  it("puts a real contribution on each pen from the model's features", () => {
    const steps = penTrace(model, PRIZE);
    const last = steps[steps.length - 1]!;
    expect(last.wording + last.links + last.pairs).not.toBe(0);
    const spike = strongestSpike(steps);
    expect(spike).not.toBeNull();
    expect(spike!.surface.length).toBeGreaterThan(0);
  });
});
