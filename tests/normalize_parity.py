#!/usr/bin/env python3
"""Check Python normalize_input against the same cases as tests/normalize.test.ts."""
from train import normalize_input, tokenize

CASES = [
    ("fr\u200bee prize", "free prize"),
    ("fr\u0435\u0435 prize", "free prize"),
    ("c l a i m your prize", "claim your prize"),
    ("see hxxp://bit[.]ly/x now", "see http://bit.ly/x now"),
    ("you won a fr33 prize", "you won a fr33 prize"),
    ("150p per msg", "150p per msg"),
    ("see you 2nite", "see you 2nite"),
]

def main() -> None:
    failed = 0
    for raw, expected in CASES:
        got = normalize_input(raw)
        if got != expected:
            print(f"FAIL {raw!r}: {got!r} != {expected!r}")
            failed += 1
    if tokenize("150p per msg") != ["150p", "per", "msg"]:
        print("FAIL 150p tokens", tokenize("150p per msg"))
        failed += 1
    if failed:
        raise SystemExit(failed)
    print(f"python normalize parity: {len(CASES)} cases ok")

if __name__ == "__main__":
    main()
