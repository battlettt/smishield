#!/usr/bin/env python3
"""Measure how recall falls when held-out spam is rewritten with realistic evasions.

Applies look-alike characters, zero-width characters, spacing tricks, leetspeak
and link rewording to the same stratified 80/20 split as train.py (seed 42).
Scores with docs/model.json. Writes docs/robustness.json.

Usage:
  python3 python/robustness.py              # current scoring path
  python3 python/robustness.py --stage before
  python3 python/robustness.py --stage after
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
from sklearn.model_selection import train_test_split

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "python"))

from train import SEED, TEST_SIZE, load_dataset  # noqa: E402
from score import load_model, score  # noqa: E402

OUT_PATH = ROOT / "docs" / "robustness.json"

# Cyrillic and Greek look-alikes that survive a casual glance.
LOOKALIKE = str.maketrans({
    "a": "а",  # Cyrillic
    "e": "е",
    "o": "о",
    "p": "р",
    "c": "с",
    "x": "х",
    "y": "у",
    "A": "А",
    "E": "Е",
    "O": "О",
    "B": "В",
    "H": "Н",
    "i": "і",  # Ukrainian i
    "s": "ѕ",
})

ZW = "\u200b"  # zero-width space
LEET = str.maketrans({
    "a": "4",
    "e": "3",
    "i": "1",
    "o": "0",
    "s": "5",
    "t": "7",
    "A": "4",
    "E": "3",
    "I": "1",
    "O": "0",
    "S": "5",
    "T": "7",
})


def evade_lookalike(text: str) -> str:
    return text.translate(LOOKALIKE)


def evade_zerowidth(text: str) -> str:
    out = []
    for i, ch in enumerate(text):
        out.append(ch)
        if ch.isalnum() and i + 1 < len(text) and text[i + 1].isalnum():
            out.append(ZW)
    return "".join(out)


def evade_spacing(text: str) -> str:
    """Insert a space between letters of words longer than 3 characters."""
    parts = []
    buf = []
    def flush():
        if not buf:
            return
        word = "".join(buf)
        if word.isalpha() and len(word) > 3:
            parts.append(" ".join(word))
        else:
            parts.append(word)
        buf.clear()
    for ch in text:
        if ch.isalpha():
            buf.append(ch)
        else:
            flush()
            parts.append(ch)
    flush()
    return "".join(parts)


def evade_leet(text: str) -> str:
    return text.translate(LEET)


def evade_links(text: str) -> str:
    """Rewrite links so a naive URL matcher misses them."""
    t = text
    t = t.replace("https://", "hxxps://")
    t = t.replace("http://", "hxxp://")
    t = t.replace("www.", "www[.]")
    t = t.replace(".com", "[.]com")
    t = t.replace(".ly", "[.]ly")
    t = t.replace("bit.ly", "bit[.]ly")
    return t


EVASIONS = {
    "lookalike": evade_lookalike,
    "zerowidth": evade_zerowidth,
    "spacing": evade_spacing,
    "leetspeak": evade_leet,
    "links": evade_links,
}


def metrics(y_true: np.ndarray, y_pred: np.ndarray) -> dict:
    tp = int(((y_true == 1) & (y_pred == 1)).sum())
    fp = int(((y_true == 0) & (y_pred == 1)).sum())
    fn = int(((y_true == 1) & (y_pred == 0)).sum())
    tn = int(((y_true == 0) & (y_pred == 0)).sum())
    recall = tp / (tp + fn) if (tp + fn) else 0.0
    precision = tp / (tp + fp) if (tp + fp) else 0.0
    accuracy = (tp + tn) / len(y_true) if len(y_true) else 0.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) else 0.0
    return {
        "truePositives": tp,
        "falsePositives": fp,
        "falseNegatives": fn,
        "trueNegatives": tn,
        "recall": round(recall, 4),
        "precision": round(precision, 4),
        "accuracy": round(accuracy, 4),
        "f1": round(f1, 4),
        "falseAlarmRate": round(fp / (fp + tn) if (fp + tn) else 0.0, 4),
    }


def predict_all(model: dict, texts: list[str]) -> np.ndarray:
    return np.array([1 if score(model, t)["isSpam"] else 0 for t in texts], dtype=int)


def run_stage(model: dict, X_test: list[str], y_test: np.ndarray) -> dict:
    clean_pred = predict_all(model, X_test)
    clean = metrics(y_test, clean_pred)
    evasions = {}
    spam_idx = [i for i, y in enumerate(y_test) if y == 1]
    ham_idx = [i for i, y in enumerate(y_test) if y == 0]
    for name, fn in EVASIONS.items():
        attacked = list(X_test)
        for i in spam_idx:
            attacked[i] = fn(X_test[i])
        pred = predict_all(model, attacked)
        m = metrics(y_test, pred)
        still_caught = int(((y_test == 1) & (pred == 1)).sum())
        evasions[name] = {
            **m,
            "spamCaught": still_caught,
            "spamTotal": len(spam_idx),
            "recallDrop": round(clean["recall"] - m["recall"], 4),
        }
        # Ham with the same rewrite: false alarms must not jump.
        ham_attacked = list(X_test)
        for i in ham_idx:
            ham_attacked[i] = fn(X_test[i])
        ham_pred = predict_all(model, ham_attacked)
        ham_m = metrics(y_test, ham_pred)
        evasions[name]["hamFalseAlarms"] = ham_m["falsePositives"]
        evasions[name]["hamFalseAlarmRate"] = ham_m["falseAlarmRate"]

    return {"clean": clean, "evasions": evasions}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--stage", choices=["before", "after", "current"], default="current")
    args = parser.parse_args()

    rows, source = load_dataset()
    texts = [m for _, m in rows]
    y = np.array([1 if label == "spam" else 0 for label, _ in rows])
    _, X_test, _, y_test = train_test_split(
        texts, y, test_size=TEST_SIZE, stratify=y, random_state=SEED
    )
    model = load_model()
    stage = run_stage(model, list(X_test), y_test)

    existing = {}
    if OUT_PATH.exists():
        existing = json.loads(OUT_PATH.read_text(encoding="utf-8"))

    payload = {
        "note": (
            "Held-out test split from train.py (seed 42). Evasions are applied to "
            "spam messages to measure recall, and separately to ham messages to "
            "measure false alarms. Scores come from docs/model.json."
        ),
        "datasetSource": source,
        "split": {
            "seed": SEED,
            "test": int(len(X_test)),
            "testSpam": int((y_test == 1).sum()),
            "testHam": int((y_test == 0).sum()),
        },
        "evasions": list(EVASIONS),
        "before": existing.get("before"),
        "after": existing.get("after"),
    }
    if args.stage == "before":
        payload["before"] = stage
        payload["after"] = existing.get("after")
    elif args.stage == "after":
        payload["before"] = existing.get("before")
        payload["after"] = stage
    else:
        payload["current"] = stage

    OUT_PATH.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    print(f"Stage: {args.stage}")
    print(f"Clean recall {stage['clean']['recall']}  precision {stage['clean']['precision']}  "
          f"FP {stage['clean']['falsePositives']}  FN {stage['clean']['falseNegatives']}")
    for name, m in stage["evasions"].items():
        print(f"  {name:12} recall {m['recall']:.4f}  drop {m['recallDrop']:.4f}  "
              f"caught {m['spamCaught']}/{m['spamTotal']}  ham FP {m['hamFalseAlarms']}")
    print(f"Wrote {OUT_PATH}")


if __name__ == "__main__":
    main()
