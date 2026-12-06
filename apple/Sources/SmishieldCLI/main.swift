import Darwin
import Foundation
import SmishieldCore

private let versionString = "1.0.0"

private let helpText = """
smishield-swift - native offline Apple SMS smishing and spam detector

Usage:
  smishield-swift [options] "<message>"
  echo "<message>" | smishield-swift [options]
  smishield-swift --file <path> [options]

Options:
  -f, --file <path>       Score a file line by line (skips blank lines)
  -s, --sender <id>       Optional sender ID (phone number, short code, email, or name)
  -m, --model <path>      Path to model.json (defaults to SMISHIELD_MODEL or docs/model.json)
  -t, --threshold <num>   Spam probability threshold in [0, 1] (default: 0.5)
      --json              Print machine-readable JSON (NDJSON in --file mode)
  -q, --quiet             Print only the verdict ("spam" or "ham")
  -e, --exit-code         Exit 2 on likely spam/smishing, 0 on ham (1 on error)
  -v, --version           Print version and exit
  -h, --help              Show this help message
"""

private struct CLIOptions {
    var json = false
    var quiet = false
    var exitCode = false
    var filePath: String?
    var sender = ""
    var modelPath: String?
    var threshold: Double?
    var showHelp = false
    var showVersion = false
    var messageParts: [String] = []
}

private struct BatchLineJSON: Codable {
    let line: Int
    let text: String
    let verdict: String
    let label: String
    let isSpam: Bool
    let probability: Double
    let confidence: Double
    let confidenceFormatted: String
    let logit: Double
    let threshold: Double
    let summary: String
    let signals: [SmishieldSignal]
    let spamTerms: [SmishieldFeatureContribution]
    let hamTerms: [SmishieldFeatureContribution]
}

private func writeStderr(_ message: String) {
    if let data = message.data(using: .utf8) {
        FileHandle.standardError.write(data)
    }
}

private func parseArgs(_ args: [String]) throws -> CLIOptions {
    var opts = CLIOptions()
    var afterDoubleDash = false
    var i = 0

    while i < args.count {
        let arg = args[i]
        i += 1

        if afterDoubleDash {
            opts.messageParts.append(arg)
            continue
        }
        if arg == "--" {
            afterDoubleDash = true
            continue
        }

        switch arg {
        case "-h", "--help":
            opts.showHelp = true
        case "-v", "--version":
            opts.showVersion = true
        case "--json":
            opts.json = true
        case "-q", "--quiet":
            opts.quiet = true
        case "-e", "--exit-code":
            opts.exitCode = true
        case "-f", "--file":
            guard i < args.count else { throw NSError(domain: "SmishieldCLI", code: 1, userInfo: [NSLocalizedDescriptionKey: "Missing value for \(arg)"]) }
            opts.filePath = args[i]
            i += 1
        case "-s", "--sender":
            guard i < args.count else { throw NSError(domain: "SmishieldCLI", code: 1, userInfo: [NSLocalizedDescriptionKey: "Missing value for \(arg)"]) }
            opts.sender = args[i]
            i += 1
        case "-m", "--model":
            guard i < args.count else { throw NSError(domain: "SmishieldCLI", code: 1, userInfo: [NSLocalizedDescriptionKey: "Missing value for \(arg)"]) }
            opts.modelPath = args[i]
            i += 1
        case "-t", "--threshold":
            guard i < args.count else { throw NSError(domain: "SmishieldCLI", code: 1, userInfo: [NSLocalizedDescriptionKey: "Missing value for \(arg)"]) }
            let raw = args[i]
            i += 1
            guard let val = Double(raw), val.isFinite, val >= 0, val <= 1 else {
                throw NSError(domain: "SmishieldCLI", code: 1, userInfo: [NSLocalizedDescriptionKey: "Invalid threshold \"\(raw)\": expected a number between 0 and 1"])
            }
            opts.threshold = val
        default:
            if arg.hasPrefix("--file=") {
                opts.filePath = String(arg.dropFirst("--file=".count))
            } else if arg.hasPrefix("--sender=") {
                opts.sender = String(arg.dropFirst("--sender=".count))
            } else if arg.hasPrefix("--model=") {
                opts.modelPath = String(arg.dropFirst("--model=".count))
            } else if arg.hasPrefix("--threshold=") {
                let raw = String(arg.dropFirst("--threshold=".count))
                guard let val = Double(raw), val.isFinite, val >= 0, val <= 1 else {
                    throw NSError(domain: "SmishieldCLI", code: 1, userInfo: [NSLocalizedDescriptionKey: "Invalid threshold \"\(raw)\": expected a number between 0 and 1"])
                }
                opts.threshold = val
            } else if arg.hasPrefix("-") {
                throw NSError(domain: "SmishieldCLI", code: 1, userInfo: [NSLocalizedDescriptionKey: "Unknown option: \(arg)"])
            } else {
                opts.messageParts.append(arg)
            }
        }
    }

    return opts
}

private func resolveModelURL(explicitPath: String?) throws -> URL {
    let fm = FileManager.default
    if let explicit = explicitPath {
        let url = URL(fileURLWithPath: (explicit as NSString).expandingTildeInPath)
        guard fm.fileExists(atPath: url.path) else {
            throw SmishieldError.modelNotFound(url.path)
        }
        return url
    }

    if let envPath = ProcessInfo.processInfo.environment["SMISHIELD_MODEL"], !envPath.isEmpty {
        let url = URL(fileURLWithPath: (envPath as NSString).expandingTildeInPath)
        if fm.fileExists(atPath: url.path) {
            return url
        }
    }

    var searchRoots: [URL] = [
        URL(fileURLWithPath: fm.currentDirectoryPath, isDirectory: true),
        URL(fileURLWithPath: CommandLine.arguments[0]).resolvingSymlinksInPath().deletingLastPathComponent(),
    ]

    if let appSupport = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask).first {
        let installed = appSupport.appendingPathComponent("Smishield/model.json")
        if fm.fileExists(atPath: installed.path) {
            return installed
        }
    }

    for root in searchRoots {
        var dir = root
        for _ in 0..<6 {
            let docsCandidate = dir.appendingPathComponent("docs/model.json")
            if fm.fileExists(atPath: docsCandidate.path) {
                return docsCandidate
            }
            let localCandidate = dir.appendingPathComponent("model.json")
            if fm.fileExists(atPath: localCandidate.path) {
                return localCandidate
            }
            let parent = dir.deletingLastPathComponent()
            if parent.path == dir.path { break }
            dir = parent
        }
    }

    // Silence unused-mutation warning cleanly
    searchRoots.removeAll()
    throw SmishieldError.modelNotFound("pass --model <path> or set SMISHIELD_MODEL")
}

private func formatSingleHuman(_ result: SmishieldExplanation) -> String {
    let prob = String(format: "%.4f", result.probability)
    let header = result.isSpam
        ? "SPAM/SMISHING (\(result.confidenceFormatted) confidence, P(spam)=\(prob))"
        : "LEGITIMATE (\(result.confidenceFormatted) confidence, P(spam)=\(prob))"
    var lines = [header, result.summary]

    if !result.signals.isEmpty {
        lines.append("Signals:")
        for sig in result.signals {
            lines.append("  - \(sig.label): \(sig.detail)")
        }
    }

    let keyTerms = result.isSpam ? result.spamTerms : result.hamTerms
    if !keyTerms.isEmpty {
        let formatted = keyTerms.prefix(4).map { t -> String in
            let sign = t.contribution >= 0 ? "+" : ""
            return "\(t.displayTerm) (\(sign)\(String(format: "%.2f", t.contribution)))"
        }.joined(separator: ", ")
        lines.append("Top terms: \(formatted)")
    }

    return lines.joined(separator: "\n")
}

private func formatBatchLineHuman(lineNumber: Int, text: String, result: SmishieldExplanation) -> String {
    let tag = result.isSpam ? "SPAM" : "HAM "
    let prob = String(format: "%.4f", result.probability)
    let preview = text.count > 90 ? "\(text.prefix(87))..." : text
    return "L\(lineNumber)\t\(tag)\t\(result.confidenceFormatted)\tP=\(prob)\t\(preview)"
}

private func run() -> Int32 {
    let opts: CLIOptions
    do {
        opts = try parseArgs(Array(CommandLine.arguments.dropFirst()))
    } catch {
        writeStderr("smishield-swift: \(error.localizedDescription)\nRun \"smishield-swift --help\" for usage.\n")
        return 1
    }

    if opts.showHelp {
        print(helpText)
        return 0
    }
    if opts.showVersion {
        print(versionString)
        return 0
    }

    let classifier: SmishieldClassifier
    do {
        let modelURL = try resolveModelURL(explicitPath: opts.modelPath)
        classifier = try SmishieldClassifier(contentsOf: modelURL)
    } catch {
        writeStderr("smishield-swift: failed to load model: \(error.localizedDescription)\n")
        return 1
    }

    if let filePath = opts.filePath {
        let content: String
        do {
            content = try String(contentsOfFile: filePath, encoding: .utf8)
        } catch {
            writeStderr("smishield-swift: failed to read file \"\(filePath)\": \(error.localizedDescription)\n")
            return 1
        }

        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        var anySpam = false
        let lines = content.components(separatedBy: .newlines)

        for (idx, rawLine) in lines.enumerated() {
            let trimmed = rawLine.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.isEmpty { continue }
            do {
                let result = try classifier.classify(trimmed, sender: opts.sender, threshold: opts.threshold)
                if result.isSpam { anySpam = true }
                if opts.quiet {
                    print(result.label)
                } else if opts.json {
                    let row = BatchLineJSON(
                        line: idx + 1,
                        text: trimmed,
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
                        spamTerms: result.spamTerms,
                        hamTerms: result.hamTerms
                    )
                    let data = try encoder.encode(row)
                    if let s = String(data: data, encoding: .utf8) {
                        print(s)
                    }
                } else {
                    print(formatBatchLineHuman(lineNumber: idx + 1, text: trimmed, result: result))
                }
            } catch {
                writeStderr("smishield-swift: \(error.localizedDescription)\n")
                return 1
            }
        }
        return (opts.exitCode && anySpam) ? 2 : 0
    }

    var message = opts.messageParts.joined(separator: " ").trimmingCharacters(in: .whitespacesAndNewlines)
    if message.isEmpty {
        if isatty(STDIN_FILENO) != 0 {
            writeStderr("smishield-swift: provide a message argument, pipe text on stdin, or use --file <path>.\n")
            return 1
        }
        let stdinData = FileHandle.standardInput.readDataToEndOfFile()
        message = (String(data: stdinData, encoding: .utf8) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if message.isEmpty {
            writeStderr("smishield-swift: stdin was empty.\n")
            return 1
        }
    }

    do {
        let result = try classifier.classify(message, sender: opts.sender, threshold: opts.threshold)
        if opts.quiet {
            print(result.label)
        } else if opts.json {
            let encoder = JSONEncoder()
            encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
            let data = try encoder.encode(result)
            if let s = String(data: data, encoding: .utf8) {
                print(s)
            }
        } else {
            print(formatSingleHuman(result))
        }
        return (opts.exitCode && result.isSpam) ? 2 : 0
    } catch {
        writeStderr("smishield-swift: \(error.localizedDescription)\n")
        return 1
    }
}

exit(run())
