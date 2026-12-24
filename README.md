# smishield

An offline SMS smishing and spam detector that runs across the **CLI**, **Node/TypeScript library**, **native Apple Swift (iOS `ILMessageFilterExtension`, macOS arm64 binary, Quick Action, and Shortcuts)**, and **browser**. Pass a text message and you get a verdict (likely spam/smishing or likely legitimate), a confidence percentage, and a plain-English explanation of the signals behind it.

**Privacy:** every surface loads the same ~142 KB model file (`docs/model.json`) locally. Nothing you score is sent to a server, stored, or logged.

## The problem

*Smishing* (SMS phishing) is one of the most common ways people get phished. Texts get opened far more often than email, phones show little of a link's real destination, and the messages are short enough to copy and send by the million. Typical lures are fake parcel or redelivery fees, bank or account "security alerts", unpaid tolls or taxes, and prize or refund offers. Almost all of them push you to tap a link or call a number quickly.

smishield shows how a small, explainable text classifier can flag these messages on the device without sending them anywhere.

## Ways to use smishield

### 1. CLI (Node.js)

Build or install the package, then score messages from arguments, stdin, or a file:

```sh
npm install
npm run build

# Score a single message
./dist/cli.js "URGENT! You have won a £800 prize GUARANTEED. Call 09050003091"

# Pipe from stdin and use shell exit codes (2 = likely spam, 0 = ham, 1 = error)
echo "Hey, are we still on for dinner tonight?" | ./dist/cli.js --quiet --exit-code

# Machine-readable JSON with optional sender check
./dist/cli.js --json --sender 80086 "Claim your £500 voucher at https://bit.ly/3Pq9xZ"

# Batch line-by-line scoring (NDJSON when combined with --json)
./dist/cli.js --file messages.txt --json
```

When installed globally (`npm install -g .` or `npx smishield`), the `smishield` command is available directly on your `PATH`.

Supported flags:

- `--json`: output structured JSON (or NDJSON line by line with `--file`)
- `-q, --quiet`: print only the verdict (`spam` or `ham`)
- `-e, --exit-code`: exit `2` on likely spam/smishing, `0` on ham, `1` on error (useful in mail/SMS filtering scripts)
- `-f, --file <path>`: score a text file line by line (skips blank lines)
- `-s, --sender <id>`: optional sender ID (phone number, short code, email-to-SMS address, or alphanumeric sender)
- `-m, --model <path>`: path to a custom `model.json`
- `-t, --threshold <num>`: custom spam probability threshold in `[0, 1]` (default `0.5`)

### 2. Node / TypeScript library

```ts
import { classify, loadModel, scoreMessage } from "smishield";

// Loads and caches the bundled docs/model.json automatically
const result = classify(
  "USPS: Your package is on hold due to an unpaid fee. Act now: https://bit.ly/3Pq9xZ",
  { sender: "usps-alert@notify-mail.com" },
);

console.log(result.verdict);             // "likely_spam" or "likely_legitimate"
console.log(result.probability);         // P(spam) in [0, 1]
console.log(result.confidenceFormatted); // e.g. "98%" or ">99%"
console.log(result.summary);             // plain-English explanation
console.log(result.signals);             // warning signs detected in the message

// Or score directly with an explicit model instance
const model = loadModel("./docs/model.json");
const rawScore = scoreMessage("See you at 7pm!", { model });
console.log(rawScore.label, rawScore.probability);
```

### 3. Native macOS Swift CLI, Quick Action, and Apple Shortcuts

`apple/` contains a pure Swift implementation (`SmishieldCore`) and native arm64 macOS CLI (`smishield-swift`) that load the exact same `docs/model.json` with zero ML runtime dependencies:

```sh
cd apple
swift build -c release --product smishield-swift
.build/release/smishield-swift "URGENT! You won a £800 prize. Call 09050003091"
echo "See you at 7" | .build/release/smishield-swift --json
```

To install a right-click **macOS Quick Action** (*Services -> Check SMS with Smishield*) that displays an instant offline macOS notification for any highlighted message in Messages, Mail, Safari, or Notes:

```sh
./apple/macos/install-quick-action.sh
```

See [apple/shortcuts/README.md](apple/shortcuts/README.md) for macOS Apple Shortcuts setup and uninstall steps.

### 4. iOS Messages Filtering (`ILMessageFilterExtension`)

`apple/iOSExtension/MessageFilterExtension.swift` and `apple/iOSExtension/Info.plist` implement Apple's `IdentityLookup` `ILMessageFilterExtension` protocol on top of `SmishieldCore`.

- Hooks directly into iOS **Settings -> Messages -> Unknown & Spam** to filter unknown senders automatically into the Junk folder.
- Runs 100% offline on-device using the bundled `docs/model.json` (`Info.plist` omits `ILMessageFilterExtensionNetworkURL`, so iOS blocks network access from the extension).
- Step-by-step Xcode target setup is documented in [apple/shortcuts/README.md](apple/shortcuts/README.md).

## The instrument

The GitHub Pages site is a portable polygraph. It scores words, not honesty. The first screen is the open case, with a message already going through. Three pens follow real model groups: wording, links and numbers, and word pairs. The paper keeps the record.

Two loops sit under the machine. Interrogation asks you to call ten messages before the model does. Beat the machine asks you to reword a scam until the 2012 model lets it through.

An input normaliser runs in TypeScript, Python and Swift before scoring. Before and after evasion numbers are in [docs/robustness.json](docs/robustness.json). How the page maps to the model is in [docs/instrument.md](docs/instrument.md).

The page can be installed and used offline. On Android, a shared text opens in the page and stays on the device.

### 5. Browser demo

```sh
npm install
npm run build        # tsc --noEmit + esbuild browser bundle (docs/app.js) + Node API/CLI (dist/)
npm run serve        # python3 -m http.server on http://localhost:8000
```

The page has to be served over HTTP, because opening `docs/index.html` from disk blocks `fetch("model.json")`.

To deploy on **GitHub Pages**, set the source to the `main` branch, `/docs` folder. All files the page needs (`index.html`, `style.css`, `app.js`, `model.json`, `metrics.json`) are committed in `docs/`.

## How it works

```
train.py (Python, run once)                     TypeScript (browser/Node/CLI) & Swift (macOS/iOS)
───────────────────────────                     ─────────────────────────────────────────────────
SMS Spam Collection ─► tokenizer ─► TF-IDF  ─►  model.json ─► tokenizer ─► TF-IDF ─► logistic ─► verdict
(5,574 labelled SMS)   (uni+bigrams, 3,000      metrics.json  (same rules)  (same     regression   + explanation
                        terms) ─► logistic                                   idf)      (sigmoid)
                        regression
```

1. **Tokenizer** (`train.py`, `src/tokenizer.ts`, and `apple/Sources/SmishieldCore/SmishieldClassifier.swift`, kept identical). It lowercases the text and splits it into `[a-z0-9]+` words. URLs become `__url__`, and links on known shorteners (bit.ly, tinyurl.com, ...) also get `__shorturl__`. Currency symbols (£ $ €) become `__currency__`, and digit runs of 5 or more (phone numbers, short codes) become `__longnum__`. Adjacent tokens are then joined into bigrams.
2. **TF-IDF.** Uses sublinear term frequency (`1 + ln tf`), smoothed IDF and L2 normalisation, over a vocabulary capped at the 3,000 most frequent unigrams and bigrams (min document frequency 2).
3. **Logistic regression** (scikit-learn, `liblinear`, balanced class weights). `C` is chosen by 5-fold cross-validated F1 on the training split only.
4. **Export.** `train.py` writes the vocabulary, IDF values, coefficients, intercept, label mapping and decision threshold to `docs/model.json`, and the evaluation results to `docs/metrics.json`.
5. **On-device scoring** (`src/model.ts` and `SmishieldClassifier.swift`). Plain TypeScript and pure Swift each reimplement the vectoriser and compute `P(spam) = sigmoid(intercept + Σ tfidfᵢ · coefᵢ)`. A message is flagged as spam when `P(spam) ≥ 0.5`, the same rule used at training time. No ML runtime is involved.
6. **Explanation** (`src/signals.ts` and `SmishieldClassifier.swift`). The explanation lists the words and phrases that contributed most to the score (TF-IDF weight × coefficient). It also lists pattern-based warning signs: shortened URLs, other links, urgency language ("act now", "limited time", "valid 12hrs"), prize/money language, account/payment/delivery lures, premium-rate numbers and short codes, and an optional suspicious-sender check (email-to-SMS senders, short codes, look-alike names such as `AMAZ0N`). These pattern checks explain the result but **do not change the score**.

Both test suites check that the shipped runtimes match training. `tests/fixtures/parity.json` holds 100 held-out test messages together with the tokens and probabilities scikit-learn produced for them. Both the TypeScript engine and the Swift engine reproduce the exact same tokens and decisions, with probabilities agreeing within floating-point precision (`< 1e-9` in TypeScript and `2.220e-16` max error in Swift).

## Measured metrics

These come from a stratified 80/20 split with seed 42: 4,459 training messages and 1,115 test messages (966 legitimate, 149 spam). The positive class is spam. Source: `docs/metrics.json`.

| Metric    | Value  |
|-----------|--------|
| Accuracy  | 0.9901 |
| Precision | 0.9792 |
| Recall    | 0.9463 |
| F1        | 0.9625 |

Confusion matrix on the held-out test set:

|                     | Predicted legitimate | Predicted spam |
|---------------------|---------------------:|---------------:|
| Actually legitimate | 963                  | 3              |
| Actually spam       | 8                    | 141            |

The selected regularisation was `C = 10` (cross-validated F1 0.9624), trained with scikit-learn 1.9.1. The dataset file contains 5,574 messages (4,827 ham, 747 spam). Some copies of this dataset, such as the Kaggle CSV, contain 5,572 rows.

## Caveats

- **2012-era data.** The SMS Spam Collection was collected around 2011 to 2012, mostly from UK and Singapore sources. Its spam is dominated by premium-rate prize, ringtone and dating texts. Modern smishing (fake parcel fees, bank and toll alerts, shortened links) looks quite different, and the model can and does miss it. The pattern checks help explain such messages but don't affect the verdict.
- **English only.** Other languages will not be scored reliably.
- **A demo and learning project.** It is **not a substitute for carrier spam filtering** or your phone's built-in protections. A "likely legitimate" result is not a guarantee that a message is safe.
- The metrics above describe this dataset's test split. They do not predict real-world performance on today's messages.

## Tests

```sh
npm test             # vitest run (63 TypeScript tests across 8 files)
npm run test:swift   # Swift Testing suite (12 Swift tests including 100-case parity + CLI)
```

| File | Covers |
|------|--------|
| `tests/tokenizer.test.ts` | lowercasing, punctuation, URL / shortened-URL / currency / long-number handling, bigrams, config matches `model.json` |
| `tests/vectorizer.test.ts` | known unigrams and bigrams map to the right vocabulary indices, OOV handling, sublinear TF-IDF, L2 norm |
| `tests/scorer.test.ts` | real held-out spam and ham messages from the dataset classify correctly with the shipped model, confidence, sigmoid stability |
| `tests/parity.test.ts` | 100 held-out messages: TypeScript tokens, probabilities and decisions match scikit-learn |
| `tests/signals.test.ts` | a message with a shortened URL and urgency words surfaces both signals, plus prize/money, premium numbers, account lures, sender checks and summary wording |
| `tests/evidence.test.ts` | token spans match the tokenizer, evidence marks point at the right characters, the suspicion trace starts at the model prior and ends at the full-message score |
| `tests/api.test.ts` | programmatic `loadModel`, `scoreMessage`, and `classify` API, custom thresholds, and compiled `dist/api.js` |
| `tests/cli.test.ts` | `smishield` CLI argument parsing, stdin piping, `--json`, `--quiet`, `--exit-code`, `--file` batch mode, and compiled `dist/cli.js` |
| `apple/Tests/SmishieldCoreTests/SmishieldParityTests.swift` | pure Swift `SmishieldCore` tokenizer, L2 vectoriser, sigmoid stability, signals, iOS filter action mapping, 100-message parity with scikit-learn, and `smishield-swift` CLI |

All tests load `docs/model.json`, the same file the web page, Node CLI, Swift CLI, and iOS extension use.

## Retraining

Python is only used for this one-time training step. The virtual environment and the downloaded dataset are gitignored.

```sh
python3 -m venv .venv
.venv/bin/pip install scikit-learn
.venv/bin/python train.py   # or: source .venv/bin/activate && python3 train.py
npm run build && npm test && npm run test:swift
```

`train.py` first tries the original UCI URL (`.../machine-learning-databases/00228/SMSSpamCollection.zip`). As of this writing that URL returns 404, so the script falls back to UCI's current static URL and then to GitHub mirrors of the same file. The download is cached in `data/` (gitignored). The script prints the metrics and confusion matrix, then rewrites `docs/model.json`, `docs/metrics.json` and `tests/fixtures/parity.json`. If you change the tokenizer in `train.py`, make the same change in `src/tokenizer.ts` and `apple/Sources/SmishieldCore/SmishieldClassifier.swift`. Both parity suites fail if they diverge.

## Project layout

```
train.py                                           one-time training + export (Python, scikit-learn)
src/tokenizer.ts                                   tokenizer, mirrored from train.py
src/model.ts                                       model loading, TF-IDF vectoriser, sigmoid scorer
src/signals.ts                                     pattern-based warning signs + plain-English explanation
src/evidence.ts                                    suspicion trace and evidence marks for the web UI
src/main.ts                                        browser UI entry point
src/api.ts                                         installable Node/TypeScript library API
src/cli.ts                                         smishield Node CLI
docs/                                              static site (GitHub Pages) + shipped model.json & metrics.json
tests/                                             vitest suites + 100-message parity fixture
apple/Package.swift                                Swift Package manifest for SmishieldCore + smishield-swift
apple/Sources/SmishieldCore/SmishieldClassifier.swift  pure Swift TF-IDF + logistic regression + signals engine
apple/Sources/SmishieldCLI/main.swift              native arm64 macOS CLI binary (smishield-swift)
apple/iOSExtension/MessageFilterExtension.swift    iOS IdentityLookup ILMessageFilterExtension (offline)
apple/iOSExtension/Info.plist                      iOS message-filter extension plist (no network URL)
apple/macos/install-quick-action.sh                macOS Quick Action installer (Services menu notifications)
apple/shortcuts/README.md                          macOS Quick Action, Apple Shortcuts, and iOS Xcode setup guide
apple/Tests/SmishieldCoreTests/                    Swift Testing suite + 100-message parity verification
```

## Dataset and credits

T. A. Almeida, J. M. Gómez Hidalgo and A. Yamakami, *"Contributions to the Study of SMS Spam Filtering: New Collection and Results"*, ACM DocEng 2011. The SMS Spam Collection is published in the [UCI Machine Learning Repository](https://archive.ics.uci.edu/dataset/228/sms+spam+collection) (CC BY 4.0). The raw dataset is not redistributed here, apart from the 100 test messages in the parity fixture.
