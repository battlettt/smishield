import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseArgs, runCli, type CliIO } from "../src/cli";

const SPAM_MSG =
  "URGENT! We are trying to contact U. Todays draw shows that you have won a £800 prize GUARANTEED. Call 09050003091 from land line.";
const HAM_MSG = "Hey, are we still ok for dinner tonight? I'll bring the wine.";

function makeCaptureIO(stdin = "", stdinIsTTY = true): {
  io: CliIO;
  stdout: () => string;
  stderr: () => string;
} {
  let out = "";
  let err = "";
  return {
    io: {
      stdout: (s) => {
        out += s;
      },
      stderr: (s) => {
        err += s;
      },
      readStdin: async () => stdin,
      stdinIsTTY,
    },
    stdout: () => out,
    stderr: () => err,
  };
}

describe("CLI argument parsing and runner (src/cli.ts)", () => {
  it("parses flags, equals-form options, and positional message parts", () => {
    const opts = parseArgs([
      "--json",
      "--quiet",
      "--exit-code",
      "--sender=80086",
      "--threshold",
      "0.7",
      "hello",
      "world",
    ]);
    expect(opts.json).toBe(true);
    expect(opts.quiet).toBe(true);
    expect(opts.exitCode).toBe(true);
    expect(opts.sender).toBe("80086");
    expect(opts.threshold).toBe(0.7);
    expect(opts.messageParts).toEqual(["hello", "world"]);
  });

  it("rejects unknown options and invalid thresholds", () => {
    expect(() => parseArgs(["--bogus"])).toThrow(/Unknown option/);
    expect(() => parseArgs(["--threshold", "2"])).toThrow(/Invalid threshold/);
    expect(() => parseArgs(["--file"])).toThrow(/Missing value/);
  });

  it("scores a positional argument in human-readable, --json, and --quiet modes", async () => {
    const human = makeCaptureIO();
    expect(await runCli([SPAM_MSG], human.io)).toBe(0);
    expect(human.stdout()).toContain("SPAM/SMISHING");
    expect(human.stdout()).toContain("Signals:");

    const json = makeCaptureIO();
    expect(await runCli(["--json", "--sender", "80086", SPAM_MSG], json.io)).toBe(0);
    const parsed = JSON.parse(json.stdout()) as {
      verdict: string;
      label: string;
      isSpam: boolean;
      signals: { id: string }[];
    };
    expect(parsed.verdict).toBe("likely_spam");
    expect(parsed.label).toBe("spam");
    expect(parsed.isSpam).toBe(true);
    expect(parsed.signals.some((s) => s.id === "suspicious-sender")).toBe(true);

    const quiet = makeCaptureIO();
    expect(await runCli(["--quiet", HAM_MSG], quiet.io)).toBe(0);
    expect(quiet.stdout()).toBe("ham\n");
  });

  it("reads from stdin when piped and applies --exit-code", async () => {
    const spamCap = makeCaptureIO(`${SPAM_MSG}\n`, false);
    expect(await runCli(["--quiet", "--exit-code"], spamCap.io)).toBe(2);
    expect(spamCap.stdout()).toBe("spam\n");

    const hamCap = makeCaptureIO(`${HAM_MSG}\n`, false);
    expect(await runCli(["--quiet", "--exit-code"], hamCap.io)).toBe(0);
    expect(hamCap.stdout()).toBe("ham\n");
  });

  it("scores a batch file line by line with --file, --json (NDJSON), --quiet, and --exit-code", async () => {
    const dir = mkdtempSync(join(tmpdir(), "smishield-cli-"));
    const batchPath = join(dir, "messages.txt");
    writeFileSync(batchPath, `${HAM_MSG}\n\n${SPAM_MSG}\n`, "utf8");
    try {
      const ndjson = makeCaptureIO();
      expect(await runCli(["--file", batchPath, "--json", "--exit-code"], ndjson.io)).toBe(2);
      const rows = ndjson
        .stdout()
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line) as { line: number; label: string; text: string });
      expect(rows).toHaveLength(2);
      expect(rows[0]!.line).toBe(1);
      expect(rows[0]!.label).toBe("ham");
      expect(rows[1]!.line).toBe(3);
      expect(rows[1]!.label).toBe("spam");

      const quiet = makeCaptureIO();
      expect(await runCli(["--file", batchPath, "--quiet"], quiet.io)).toBe(0);
      expect(quiet.stdout()).toBe("ham\nspam\n");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("returns exit code 1 with helpful stderr when no message is provided on TTY", async () => {
    const cap = makeCaptureIO("", true);
    expect(await runCli([], cap.io)).toBe(1);
    expect(cap.stderr()).toContain("provide a message argument");
  });

  it("executes the compiled dist/cli.js binary end-to-end", () => {
    const cliPath = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
    const spamRun = spawnSync(process.execPath, [cliPath, "--quiet", "--exit-code", SPAM_MSG], {
      encoding: "utf8",
    });
    expect(spamRun.status).toBe(2);
    expect(spamRun.stdout).toBe("spam\n");

    const pipeRun = spawnSync(process.execPath, [cliPath, "--json", "--exit-code"], {
      input: HAM_MSG,
      encoding: "utf8",
    });
    expect(pipeRun.status).toBe(0);
    const parsed = JSON.parse(pipeRun.stdout) as { label: string; isSpam: boolean };
    expect(parsed.label).toBe("ham");
    expect(parsed.isSpam).toBe(false);
  });
});
