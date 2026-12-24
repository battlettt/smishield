# The instrument

Smishield is a portable polygraph that scores the words in a text message. It does not measure honesty.

## What you see

The first screen is the open case: paper bed, three pens, engraved panels, knobs, meter, and a phone wired in. A message is already going through. The phone screen is the input. Read, Interrogate, and Beat it switch on the instrument. Notes, case files, and calibration sit in a drawer. The paper keeps the record. Scroll it and tap a spike to see the word and the jump on each pen.

The threshold, paper speed, and gain knobs turn by drag or by keyboard. Beat it requires a remaining call to action: a number, a link, or a reply request.

The three pens are real groups of model features:

- Wording: ordinary word unigrams
- Links and numbers: `__url__`, `__shorturl__`, `__currency__`, `__longnum__`
- Word pairs: bigrams

Each jump is the change in that group's TF-IDF weight times coefficient after the prefix ending at that word. The pens do not jitter on every keystroke. The finding cites the words that moved the score.

Sender pattern checks are notes. They do not move the pens.

## Live, recorded, simulated

- Live: every score, pen trace, interrogation call, and beat-the-machine rewrite is computed in the page from `docs/model.json`.
- Recorded: calibration numbers from `docs/metrics.json`, and evasion numbers from `docs/robustness.json`.
- Simulated: none. Nothing on the chart is scripted to look live.

## Loops

Interrogation: ten messages, including real held-out ham and spam. You call each one before the machine does. False alarms count against you. Distrusting every message fails.

Beat the machine: rewrite a 2012 prize scam until the model calls it legitimate while it still asks for a call-back. The model was trained on 2012 texts, so this can work. The page reports the word-edit count and the pattern notes that would have caught it.

## Input normaliser

TypeScript (`src/normalize.ts`), Python (`train.py`), and Swift (`SmishieldNormalizer`) share one normaliser. It strips zero-width characters, folds look-alike letters, restores rewritten links, and joins spaced-out words. Unknown leetspeak tokens map onto vocabulary terms only when the decoded form is in the model. Clean held-out messages stay unchanged.

## Limits

- 2012-era SMS Spam Collection. Modern smishing can miss.
- English only.
- A legitimate call is not proof a message is safe.
- After the normaliser, spacing recall is 0.9195 and leetspeak recall is 0.9262 on the held-out spam (`docs/robustness.json`). Short leet forms and some two-letter splits still work.
- Leetspeak written into ordinary messages raises false alarms from 3 to 25 of 966 held-out ham texts (`docs/robustness.json`).
- Link rewrites did not drop recall on this 2012 set, because most spam here is caught by wording and numbers.

## Offline

`docs/manifest.webmanifest` and `docs/sw.js` make the page installable. Android share target uses GET `text`, `title`, and `url`. Shared text stays on the device.

## Build

```sh
npm install
npm test
npm run test:swift
npm run build
npm run serve
```

Robustness, after the dataset is cached by `train.py`:

```sh
python3 python/robustness.py --stage after
```

The page must be served over HTTP so it can fetch `model.json`.
