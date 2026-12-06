import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { classify, describeTerm, loadModel, type ClassifyResult } from "./api";

export interface CliOptions {
  json: boolean;
  quiet: boolean;
  exitCode: boolean;
  file?: string;
  sender?: string;
  modelPath?: string;
  threshold?: number;
  help: boolean;
  version: boolean;
  messageParts: string[];
}

export interface CliIO {
  stdout: (chunk: string) => void;
  stderr: (chunk: string) => void;
  readStdin: () => Promise<string>;
  stdinIsTTY: boolean;
}

const VERSION = "1.0.0";

const HELP_TEXT = `smishield - offline SMS smishing and spam detector

Usage:
  smishield [options] "<message>"
  echo "<message>" | smishield [options]
  smishield --file <path> [options]

Options:
  -f, --file <path>       Score a file line by line (skips blank lines)
  -s, --sender <id>       Optional sender ID (phone number, short code, email, or name)
  -m, --model <path>      Path to a custom model.json file
  -t, --threshold <num>   Spam probability threshold in [0, 1] (default: 0.5)
      --json              Print machine-readable JSON (NDJSON in --file mode)
  -q, --quiet             Print only the verdict ("spam" or "ham")
  -e, --exit-code         Exit 2 on likely spam/smishing, 0 on ham (1 on error)
  -v, --version           Print version and exit
  -h, --help              Show this help message

Examples:
  smishield "URGENT! You won a £800 prize. Call 09050003091 now"
  echo "See you at 7pm for dinner" | smishield --quiet --exit-code
  smishield --file inbox.txt --json
`;

export function parseArgs(argv: readonly string[]): CliOptions {
  const opts: CliOptions = {
    json: false,
    quiet: false,
    exitCode: false,
    help: false,
    version: false,
    messageParts: [],
  };

  let afterDoubleDash = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (afterDoubleDash) {
      opts.messageParts.push(arg);
      continue;
    }
    if (arg === "--") {
      afterDoubleDash = true;
      continue;
    }
    if (arg === "--help" || arg === "-h") {
      opts.help = true;
      continue;
    }
    if (arg === "--version" || arg === "-v") {
      opts.version = true;
      continue;
    }
    if (arg === "--json") {
      opts.json = true;
      continue;
    }
    if (arg === "--quiet" || arg === "-q") {
      opts.quiet = true;
      continue;
    }
    if (arg === "--exit-code" || arg === "-e") {
      opts.exitCode = true;
      continue;
    }
    if (arg === "--file" || arg === "-f") {
      const next = argv[++i];
      if (!next) throw new Error(`Missing value for ${arg}`);
      opts.file = next;
      continue;
    }
    if (arg.startsWith("--file=")) {
      const val = arg.slice("--file=".length);
      if (!val) throw new Error("Missing value for --file");
      opts.file = val;
      continue;
    }
    if (arg === "--sender" || arg === "-s") {
      const next = argv[++i];
      if (next === undefined) throw new Error(`Missing value for ${arg}`);
      opts.sender = next;
      continue;
    }
    if (arg.startsWith("--sender=")) {
      opts.sender = arg.slice("--sender=".length);
      continue;
    }
    if (arg === "--model" || arg === "-m") {
      const next = argv[++i];
      if (!next) throw new Error(`Missing value for ${arg}`);
      opts.modelPath = next;
      continue;
    }
    if (arg.startsWith("--model=")) {
      const val = arg.slice("--model=".length);
      if (!val) throw new Error("Missing value for --model");
      opts.modelPath = val;
      continue;
    }
    if (arg === "--threshold" || arg === "-t") {
      const next = argv[++i];
      if (!next) throw new Error(`Missing value for ${arg}`);
      const n = Number(next);
      if (!Number.isFinite(n) || n < 0 || n > 1) {
        throw new Error(`Invalid threshold "${next}": expected a number between 0 and 1`);
      }
      opts.threshold = n;
      continue;
    }
    if (arg.startsWith("--threshold=")) {
      const raw = arg.slice("--threshold=".length);
      const n = Number(raw);
      if (!raw || !Number.isFinite(n) || n < 0 || n > 1) {
        throw new Error(`Invalid threshold "${raw}": expected a number between 0 and 1`);
      }
      opts.threshold = n;
      continue;
    }
    if (arg.startsWith("-")) {
      throw new Error(`Unknown option: ${arg}`);
    }
    opts.messageParts.push(arg);
  }

  return opts;
}

function serializeResult(result: ClassifyResult, extra?: { line?: number; text?: string }): Record<string, unknown> {
  return {
    ...(extra ?? {}),
    verdict: result.verdict,
    label: result.label,
    isSpam: result.isSpam,
    probability: result.probability,
    confidence: result.confidence,
    confidenceFormatted: result.confidenceFormatted,
    logit: result.logit,
    threshold: result.threshold,
    summary: result.summary,
    signals: result.signals,
    spamTerms: result.spamTerms.map((t) => ({
      term: t.term,
      displayTerm: describeTerm(t.term),
      weight: t.weight,
      coef: t.coef,
      contribution: t.contribution,
    })),
    hamTerms: result.hamTerms.map((t) => ({
      term: t.term,
      displayTerm: describeTerm(t.term),
      weight: t.weight,
      coef: t.coef,
      contribution: t.contribution,
    })),
  };
}

function formatSingleHuman(result: ClassifyResult): string {
  const verdictLine = result.isSpam
    ? `SPAM/SMISHING (${result.confidenceFormatted} confidence, P(spam)=${result.probability.toFixed(4)})`
    : `LEGITIMATE (${result.confidenceFormatted} confidence, P(spam)=${result.probability.toFixed(4)})`;

  const lines = [verdictLine, result.summary];

  if (result.signals.length > 0) {
    lines.push("Signals:");
    for (const sig of result.signals) {
      lines.push(`  - ${sig.label}: ${sig.detail}`);
    }
  }

  const keyTerms = result.isSpam ? result.spamTerms : result.hamTerms;
  if (keyTerms.length > 0) {
    const formatted = keyTerms
      .slice(0, 4)
      .map((t) => `${describeTerm(t.term)} (${t.contribution >= 0 ? "+" : ""}${t.contribution.toFixed(2)})`)
      .join(", ");
    lines.push(`Top terms: ${formatted}`);
  }

  return `${lines.join("\n")}\n`;
}

function formatBatchLineHuman(lineNumber: number, text: string, result: ClassifyResult): string {
  const tag = result.isSpam ? "SPAM" : "HAM ";
  const preview = text.length > 90 ? `${text.slice(0, 87)}...` : text;
  return `L${lineNumber}\t${tag}\t${result.confidenceFormatted}\tP=${result.probability.toFixed(4)}\t${preview}\n`;
}

async function defaultReadStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : (chunk as Buffer));
  }
  return Buffer.concat(chunks).toString("utf8");
}

function defaultIO(): CliIO {
  return {
    stdout: (s) => process.stdout.write(s),
    stderr: (s) => process.stderr.write(s),
    readStdin: defaultReadStdin,
    stdinIsTTY: Boolean(process.stdin.isTTY),
  };
}

export async function runCli(argv: readonly string[], io: CliIO = defaultIO()): Promise<number> {
  let opts: CliOptions;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    io.stderr(`smishield: ${(err as Error).message}\nRun "smishield --help" for usage.\n`);
    return 1;
  }

  if (opts.help) {
    io.stdout(HELP_TEXT);
    return 0;
  }
  if (opts.version) {
    io.stdout(`${VERSION}\n`);
    return 0;
  }

  let model;
  try {
    model = opts.modelPath ? loadModel(opts.modelPath) : loadModel();
  } catch (err) {
    io.stderr(`smishield: failed to load model: ${(err as Error).message}\n`);
    return 1;
  }

  const classifyOpts = {
    model,
    sender: opts.sender,
    threshold: opts.threshold,
  };

  if (opts.file) {
    let raw: string;
    try {
      raw = readFileSync(opts.file, "utf8");
    } catch (err) {
      io.stderr(`smishield: failed to read file "${opts.file}": ${(err as Error).message}\n`);
      return 1;
    }

    const lines = raw.split(/\r?\n/);
    let anySpam = false;

    for (let idx = 0; idx < lines.length; idx++) {
      const lineText = lines[idx]!.trim();
      if (!lineText) continue;
      const result = classify(lineText, classifyOpts);
      if (result.isSpam) anySpam = true;

      if (opts.quiet) {
        io.stdout(`${result.label}\n`);
      } else if (opts.json) {
        io.stdout(`${JSON.stringify(serializeResult(result, { line: idx + 1, text: lineText }))}\n`);
      } else {
        io.stdout(formatBatchLineHuman(idx + 1, lineText, result));
      }
    }

    return opts.exitCode && anySpam ? 2 : 0;
  }

  let message = opts.messageParts.join(" ").trim();
  if (!message) {
    if (io.stdinIsTTY) {
      io.stderr("smishield: provide a message argument, pipe text on stdin, or use --file <path>.\n");
      return 1;
    }
    message = (await io.readStdin()).trim();
    if (!message) {
      io.stderr("smishield: stdin was empty.\n");
      return 1;
    }
  }

  const result = classify(message, classifyOpts);
  if (opts.quiet) {
    io.stdout(`${result.label}\n`);
  } else if (opts.json) {
    io.stdout(`${JSON.stringify(serializeResult(result), null, 2)}\n`);
  } else {
    io.stdout(formatSingleHuman(result));
  }

  return opts.exitCode && result.isSpam ? 2 : 0;
}

function isDirectExecution(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isDirectExecution()) {
  runCli(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (err) => {
      process.stderr.write(`smishield: ${(err as Error).message}\n`);
      process.exitCode = 1;
    },
  );
}
