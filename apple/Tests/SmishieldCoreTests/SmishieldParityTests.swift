import Foundation
import Testing
@testable import SmishieldCore

private struct ParityFixture: Codable {
    struct Case: Codable {
        let text: String
        let label: String
        let tokens: [String]
        let probability: Double
        let predicted: String
    }

    let threshold: Double
    let cases: [Case]
}

private struct CLIJSONOutput: Codable {
    let verdict: String
    let label: String
    let isSpam: Bool
    let probability: Double
    let signals: [SmishieldSignal]
}

@Suite("SmishieldCore Swift Engine & Parity Tests")
struct SmishieldParityTests {
    private static func repoRootURL() -> URL {
        // File path: <repo>/apple/Tests/SmishieldCoreTests/SmishieldParityTests.swift
        URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent() // SmishieldCoreTests
            .deletingLastPathComponent() // Tests
            .deletingLastPathComponent() // apple
            .deletingLastPathComponent() // repo root
    }

    private func loadShippedClassifier() throws -> SmishieldClassifier {
        let modelURL = Self.repoRootURL().appendingPathComponent("docs/model.json")
        return try SmishieldClassifier(contentsOf: modelURL)
    }

    private func loadParityFixture() throws -> ParityFixture {
        let fixtureURL = Self.repoRootURL().appendingPathComponent("tests/fixtures/parity.json")
        let data = try Data(contentsOf: fixtureURL)
        return try JSONDecoder().decode(ParityFixture.self, from: data)
    }

    private func cliBinaryURL() throws -> URL {
        let debugBin = Self.repoRootURL().appendingPathComponent("apple/.build/debug/smishield-swift")
        if FileManager.default.isExecutableFile(atPath: debugBin.path) {
            return debugBin
        }
        let armBin = Self.repoRootURL().appendingPathComponent("apple/.build/arm64-apple-macosx/debug/smishield-swift")
        if FileManager.default.isExecutableFile(atPath: armBin.path) {
            return armBin
        }
        throw SmishieldError.modelNotFound("smishield-swift binary not found in .build")
    }

    private func runCLI(args: [String], stdin: String? = nil) throws -> (status: Int32, stdout: String, stderr: String) {
        let proc = Process()
        proc.executableURL = try cliBinaryURL()
        proc.arguments = args
        proc.currentDirectoryURL = Self.repoRootURL()

        let outPipe = Pipe()
        let errPipe = Pipe()
        proc.standardOutput = outPipe
        proc.standardError = errPipe

        if let stdinText = stdin {
            let inPipe = Pipe()
            proc.standardInput = inPipe
            try proc.run()
            if let data = stdinText.data(using: .utf8) {
                inPipe.fileHandleForWriting.write(data)
            }
            inPipe.fileHandleForWriting.closeFile()
        } else {
            try proc.run()
        }

        proc.waitUntilExit()
        let outStr = String(data: outPipe.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8) ?? ""
        let errStr = String(data: errPipe.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8) ?? ""
        return (proc.terminationStatus, outStr, errStr)
    }

    @Test("Loads shipped docs/model.json metadata cleanly")
    func loadsShippedModelMetadata() throws {
        let classifier = try loadShippedClassifier()
        #expect(classifier.model.format == "smishield-tfidf-logreg")
        #expect(classifier.model.vocabulary.count == 3000)
        #expect(classifier.model.idf.count == 3000)
        #expect(classifier.model.coef.count == 3000)
        #expect(classifier.model.threshold == 0.5)
    }

    @Test("Tokenizes identically to Python/TypeScript across all 100 held-out messages")
    func tokenizerMatchesPythonOnAll100HeldOutMessages() throws {
        let classifier = try loadShippedClassifier()
        let fixture = try loadParityFixture()

        #expect(fixture.cases.count >= 100)
        #expect(fixture.threshold == classifier.model.threshold)

        for (idx, item) in fixture.cases.enumerated() {
            let actualTokens = classifier.tokenize(item.text)
            #expect(
                actualTokens == item.tokens,
                "Token mismatch on parity case #\(idx): \(item.text)"
            )
        }
    }

    @Test("Matches scikit-learn and TypeScript probabilities within 1e-6 on all 100 held-out messages")
    func probabilitiesAndDecisionsMatchScikitLearnWithin1eMinus6() throws {
        let classifier = try loadShippedClassifier()
        let fixture = try loadParityFixture()

        var maxAbsDiff = 0.0
        for (idx, item) in fixture.cases.enumerated() {
            let s = try classifier.score(item.text)
            let diff = abs(s.probability - item.probability)
            if diff > maxAbsDiff {
                maxAbsDiff = diff
            }
            #expect(
                diff < 1e-6,
                "Probability diff \(diff) exceeded 1e-6 on parity case #\(idx): \(item.text)"
            )
            #expect(
                s.label == item.predicted,
                "Label mismatch on parity case #\(idx): \(item.text)"
            )
        }

        print(String(format: "[SmishieldParityTests] Verified %d cases, max |P_swift - P_sklearn| = %.3e", fixture.cases.count, maxAbsDiff))
        #expect(maxAbsDiff < 1e-6)
    }

    @Test("Applies URL, shortener, currency, and long-number tokenizer rules")
    func tokenizerSpecialRulesAndUrlDomainExtraction() throws {
        let classifier = try loadShippedClassifier()

        #expect(
            classifier.tokenize("Visit https://bit.ly/3Pq9xZ to claim £500! Call 09050003091.")
                == ["visit", "__url__", "__shorturl__", "to", "claim", "__currency__", "500", "call", "__longnum__"]
        )
        #expect(
            classifier.tokenize("Check www.example.com/path?a=1 and $20 or €5")
                == ["check", "__url__", "and", "__currency__", "20", "or", "__currency__", "5"]
        )
        #expect(SmishieldClassifier.urlDomain("https://www.bit.ly/abc?x=1") == "bit.ly")
        #expect(SmishieldClassifier.urlDomain("example.co.uk/test).") == "example.co.uk")
    }

    @Test("Normaliser matches TypeScript and Python on evasion cases")
    func normaliserMatchesSharedCases() throws {
        #expect(SmishieldNormalizer.normalizeInput("fr\u{200B}ee prize") == "free prize")
        #expect(SmishieldNormalizer.normalizeInput("fr\u{0435}\u{0435} prize") == "free prize")
        #expect(SmishieldNormalizer.normalizeInput("c l a i m your prize") == "claim your prize")
        #expect(SmishieldNormalizer.normalizeInput("see hxxp://bit[.]ly/x now") == "see http://bit.ly/x now")
        #expect(SmishieldNormalizer.normalizeInput("you won a fr33 prize") == "you won a fr33 prize")
        #expect(SmishieldNormalizer.normalizeInput("150p per msg") == "150p per msg")
        #expect(SmishieldNormalizer.normalizeInput("see you 2nite") == "see you 2nite")
        let classifier = try loadShippedClassifier()
        #expect(classifier.tokenize("150p per msg") == ["150p", "per", "msg"])
        let clean = try classifier.score("you won a free prize")
        let leet = try classifier.score("you won a fr33 prize")
        #expect(abs(clean.probability - leet.probability) < 1e-9)
    }

    @Test("Vectorizes text to unit L2 norm and returns empty vector for OOV text")
    func vectorizerProducesUnitL2Norm() throws {
        let classifier = try loadShippedClassifier()
        let vec = classifier.vectorize("FREE entry in 2 a wkly comp to win FA Cup final tkts")
        #expect(!vec.isEmpty)
        let norm = sqrt(vec.values.reduce(0.0) { $0 + $1 * $1 })
        #expect(abs(norm - 1.0) < 1e-12)

        #expect(classifier.vectorize("xyzzyplugh nonexistentterm").isEmpty)
    }

    @Test("Sigmoid stays numerically stable at extremes")
    func sigmoidNumericalStability() {
        #expect(abs(SmishieldClassifier.sigmoid(0.0) - 0.5) < 1e-12)
        #expect(abs(SmishieldClassifier.sigmoid(1000.0) - 1.0) < 1e-12)
        #expect(abs(SmishieldClassifier.sigmoid(-1000.0) - 0.0) < 1e-12)
    }

    @Test("Extracts warning signals and plain-English explanations")
    func signalsAndPlainEnglishExplanation() throws {
        let classifier = try loadShippedClassifier()
        let result = try classifier.classify(
            "URGENT! Claim your £800 prize now via https://bit.ly/3Pq9xZ or call 09050003091",
            sender: "80086"
        )

        #expect(result.isSpam)
        #expect(result.verdict == "likely_spam")
        #expect(result.label == "spam")
        #expect(result.summary.contains("Likely spam/smishing"))

        let signalIds = Set(result.signals.map(\.id))
        #expect(signalIds.contains(.shortenedUrl))
        #expect(signalIds.contains(.urgency))
        #expect(signalIds.contains(.prizeMoney))
        #expect(signalIds.contains(.premiumNumber))
        #expect(signalIds.contains(.suspiciousSender))
        #expect(!result.spamTerms.isEmpty)
    }

    @Test("Flags suspicious sender patterns without flagging ordinary phone numbers")
    func senderSignalDetectionPatterns() {
        #expect(SmishieldClassifier.senderSignal("alerts@notify-mail.com") != nil)
        #expect(SmishieldClassifier.senderSignal("80086") != nil)
        #expect(SmishieldClassifier.senderSignal("AMAZ0N") != nil)
        #expect(SmishieldClassifier.senderSignal("+1 415 555 0199") == nil)
        #expect(SmishieldClassifier.senderSignal("") == nil)
    }

    @Test("Maps messages cleanly to offline iOS ILMessageFilterExtension actions")
    func offlineFilterDecisionMappingForiOSExtension() throws {
        let classifier = try loadShippedClassifier()

        #expect(
            classifier.evaluateFilterDecision(
                messageBody: "URGENT! We are trying to contact U. You have won a £800 prize GUARANTEED. Call 09050003091"
            ) == .junk
        )
        #expect(
            classifier.evaluateFilterDecision(
                messageBody: "Hey, are we still on for dinner tonight? I will bring the wine."
            ) == .allow
        )
        #expect(classifier.evaluateFilterDecision(messageBody: nil) == .allow)
        #expect(classifier.evaluateFilterDecision(messageBody: "   ") == .allow)
    }

    @Test("smishield-swift CLI scores positional arguments with --json and --exit-code")
    func cliPositionalJsonAndExitCode() throws {
        let run = try runCLI(args: [
            "--json",
            "--exit-code",
            "--sender", "80086",
            "URGENT! You have won a £800 prize GUARANTEED. Call 09050003091",
        ])
        #expect(run.status == 2)
        let data = try #require(run.stdout.data(using: .utf8))
        let decoded = try JSONDecoder().decode(CLIJSONOutput.self, from: data)
        #expect(decoded.verdict == "likely_spam")
        #expect(decoded.label == "spam")
        #expect(decoded.isSpam)
        #expect(decoded.probability > 0.95)
        #expect(decoded.signals.contains(where: { $0.id == .suspiciousSender }))
    }

    @Test("smishield-swift CLI reads stdin with --quiet and --exit-code")
    func cliStdinQuietHam() throws {
        let run = try runCLI(
            args: ["--quiet", "--exit-code"],
            stdin: "Hey, are we still ok for dinner tonight?\n"
        )
        #expect(run.status == 0)
        #expect(run.stdout.trimmingCharacters(in: .whitespacesAndNewlines) == "ham")
    }

    @Test("smishield-swift CLI scores batch files with --file")
    func cliBatchFileScoring() throws {
        let tmpDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("smishield-swift-test-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: tmpDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tmpDir) }

        let batchURL = tmpDir.appendingPathComponent("inbox.txt")
        let contents = """
        Hey, see you at 7pm for dinner

        URGENT! You have won a £800 prize GUARANTEED. Call 09050003091
        """
        try contents.write(to: batchURL, atomically: true, encoding: .utf8)

        let run = try runCLI(args: ["--file", batchURL.path, "--quiet", "--exit-code"])
        #expect(run.status == 2)
        let lines = run.stdout
            .split(whereSeparator: \.isNewline)
            .map(String.init)
        #expect(lines == ["ham", "spam"])
    }
}
