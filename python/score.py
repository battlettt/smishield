"""Score a message with the shipped docs/model.json, matching TypeScript and Swift.

Used by the robustness suite. Training stays in train.py.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

from train import canonicalize_token, tokenize

ROOT = Path(__file__).resolve().parent.parent
MODEL_PATH = ROOT / "docs" / "model.json"


def load_model(path: Path = MODEL_PATH) -> dict:
    raw = json.loads(path.read_text(encoding="utf-8"))
    if raw.get("format") != "smishield-tfidf-logreg":
        raise ValueError("Not a smishield model file")
    index = {term: i for i, term in enumerate(raw["vocabulary"])}
    return {"raw": raw, "index": index}


def sigmoid(z: float) -> float:
    if z >= 0:
        return 1.0 / (1.0 + math.exp(-z))
    e = math.exp(z)
    return e / (1.0 + e)


def grams_for(model: dict, text: str) -> list[str]:
    toks = [canonicalize_token(t, model["index"]) for t in tokenize(text)]
    grams = list(toks)
    grams.extend(f"{a} {b}" for a, b in zip(toks, toks[1:]))
    return grams


def vectorize(model: dict, text: str) -> dict[int, float]:
    counts: dict[int, int] = {}
    for gram in grams_for(model, text):
        i = model["index"].get(gram)
        if i is not None:
            counts[i] = counts.get(i, 0) + 1
    vec: dict[int, float] = {}
    sum_sq = 0.0
    sublinear = model["raw"]["tfidf"]["sublinearTf"]
    idf = model["raw"]["idf"]
    for i, tf in counts.items():
        t = (1.0 + math.log(tf)) if sublinear else float(tf)
        w = t * idf[i]
        vec[i] = w
        sum_sq += w * w
    norm = math.sqrt(sum_sq)
    if norm > 0:
        for i, w in vec.items():
            vec[i] = w / norm
    return vec


def score(model: dict, text: str) -> dict:
    vec = vectorize(model, text)
    raw = model["raw"]
    logit = raw["intercept"]
    for i, w in vec.items():
        logit += w * raw["coef"][i]
    probability = sigmoid(logit)
    is_spam = probability >= raw["threshold"]
    return {
        "label": "spam" if is_spam else "ham",
        "isSpam": is_spam,
        "probability": probability,
        "logit": logit,
    }


def tokens_of(text: str) -> list[str]:
    return tokenize(text)
