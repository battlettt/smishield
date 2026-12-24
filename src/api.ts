import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  loadModel as parseModel,
  score,
  sigmoid,
  vectorize,
  type FeatureContribution,
  type Model,
  type ModelJson,
  type Score,
  type SparseVector,
} from "./model";
import {
  describeTerm,
  detectSignals,
  explain,
  formatConfidence,
  senderSignal,
  type Explanation,
  type Signal,
  type SignalId,
} from "./signals";
import { normalizeInput, wasNormalized } from "./normalize";
import {
  analyze,
  findUrls,
  isShortenerDomain,
  tokenize,
  urlDomain,
} from "./tokenizer";

export {
  analyze,
  describeTerm,
  detectSignals,
  explain,
  findUrls,
  formatConfidence,
  isShortenerDomain,
  normalizeInput,
  senderSignal,
  sigmoid,
  tokenize,
  urlDomain,
  vectorize,
  wasNormalized,
};

export type {
  Explanation,
  FeatureContribution,
  Model,
  ModelJson,
  Score,
  Signal,
  SignalId,
  SparseVector,
};

export interface ScoreOptions {
  /** Preloaded model instance. Defaults to the bundled docs/model.json. */
  model?: Model;
  /** Optional decision threshold in [0, 1]. Defaults to model.raw.threshold (0.5). */
  threshold?: number;
}

export interface ClassifyOptions extends ScoreOptions {
  /** Optional sender ID (phone number, short code, email, or alphanumeric sender). */
  sender?: string;
}

export interface ClassifyResult {
  verdict: "likely_spam" | "likely_legitimate";
  label: "spam" | "ham";
  isSpam: boolean;
  probability: number;
  confidence: number;
  confidenceFormatted: string;
  logit: number;
  threshold: number;
  summary: string;
  signals: Signal[];
  spamTerms: FeatureContribution[];
  hamTerms: FeatureContribution[];
  score: Score;
}

let cachedDefaultModel: Model | null = null;

/** Absolute path to the bundled docs/model.json shipped with this package. */
export function defaultModelPath(): string {
  return fileURLToPath(new URL("../docs/model.json", import.meta.url));
}

function validateThreshold(threshold: number): void {
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1) {
    throw new RangeError(`Threshold must be a finite number between 0 and 1, got ${threshold}`);
  }
}

function withThreshold(model: Model, threshold?: number): Model {
  if (threshold === undefined) return model;
  validateThreshold(threshold);
  if (threshold === model.raw.threshold) return model;
  return {
    raw: { ...model.raw, threshold },
    index: model.index,
  };
}

/**
 * Loads a Smishield TF-IDF + logistic regression model.
 *
 * - With no argument, loads and caches the bundled `docs/model.json`.
 * - With a file path (`string`) or `URL`, reads and parses that JSON file from disk.
 * - With an already-parsed object, validates and indexes it directly.
 */
export function loadModel(source?: string | URL | ModelJson | unknown): Model {
  if (source === undefined) {
    if (!cachedDefaultModel) {
      const raw = JSON.parse(readFileSync(defaultModelPath(), "utf8")) as unknown;
      cachedDefaultModel = parseModel(raw);
    }
    return cachedDefaultModel;
  }
  if (typeof source === "string" || source instanceof URL) {
    const raw = JSON.parse(readFileSync(source, "utf8")) as unknown;
    return parseModel(raw);
  }
  return parseModel(source);
}

/** Scores a single SMS message using the statistical TF-IDF + logistic regression model. */
export function scoreMessage(text: string, options: ScoreOptions = {}): Score {
  const model = withThreshold(options.model ?? loadModel(), options.threshold);
  return score(model, text);
}

/** Scores a message and returns a full verdict, confidence, pattern signals, and summary. */
export function classify(text: string, options: ClassifyOptions = {}): ClassifyResult {
  const model = withThreshold(options.model ?? loadModel(), options.threshold);
  const explanation = explain(model, text, options.sender ?? "");
  const s = explanation.score;
  return {
    verdict: s.isSpam ? "likely_spam" : "likely_legitimate",
    label: s.label,
    isSpam: s.isSpam,
    probability: s.probability,
    confidence: s.confidence,
    confidenceFormatted: formatConfidence(s.confidence),
    logit: s.logit,
    threshold: model.raw.threshold,
    summary: explanation.summary,
    signals: explanation.signals,
    spamTerms: explanation.spamTerms,
    hamTerms: explanation.hamTerms,
    score: s,
  };
}
