import Foundation

// MARK: - Model Schema (matches docs/model.json exported by train.py)

public struct SmishieldTokenizerConfig: Codable, Sendable {
    public let lowercase: Bool
    public let ngramRange: [Int]
    public let urlToken: String
    public let shortUrlToken: String
    public let currencyToken: String
    public let longNumberToken: String
    public let longNumberMinDigits: Int
    public let shortenerDomains: [String]
}

public struct SmishieldTfidfConfig: Codable, Sendable {
    public let sublinearTf: Bool
    public let smoothIdf: Bool
    public let norm: String
}

public struct SmishieldModelFile: Codable, Sendable {
    public let format: String
    public let version: Int
    public let labels: [String: String]
    public let positiveLabel: String
    public let threshold: Double
    public let tokenizer: SmishieldTokenizerConfig
    public let tfidf: SmishieldTfidfConfig
    public let vocabulary: [String]
    public let idf: [Double]
    public let coef: [Double]
    public let intercept: Double
}

public enum SmishieldError: Error, LocalizedError, Sendable {
    case invalidFormat(String)
    case arrayLengthMismatch(vocab: Int, idf: Int, coef: Int)
    case unsupportedNorm(String)
    case invalidThreshold(Double)
    case modelNotFound(String)

    public var errorDescription: String? {
        switch self {
        case .invalidFormat(let found):
            return "Not a smishield model file (format: \(found))"
        case .arrayLengthMismatch(let vocab, let idf, let coef):
            return "Model arrays disagree: vocab=\(vocab) idf=\(idf) coef=\(coef)"
        case .unsupportedNorm(let norm):
            return "Unsupported TF-IDF norm: \(norm)"
        case .invalidThreshold(let value):
            return "Threshold must be finite and between 0 and 1, got \(value)"
        case .modelNotFound(let detail):
            return "Could not locate model.json: \(detail)"
        }
    }
}

// MARK: - Output Types

public struct SmishieldFeatureContribution: Codable, Sendable, Equatable {
    public let term: String
    public let displayTerm: String
    public let weight: Double
    public let coef: Double
    public let contribution: Double
}

public struct SmishieldScore: Codable, Sendable {
    public let label: String
    public let isSpam: Bool
    public let probability: Double
    public let confidence: Double
    public let logit: Double
    public let threshold: Double
    public let contributions: [SmishieldFeatureContribution]
}

public enum SmishieldSignalId: String, Codable, Sendable {
    case shortenedUrl = "shortened-url"
    case link = "link"
    case urgency = "urgency"
    case prizeMoney = "prize-money"
    case accountSecurity = "account-security"
    case premiumNumber = "premium-number"
    case suspiciousSender = "suspicious-sender"
}

public struct SmishieldSignal: Codable, Sendable, Equatable {
    public let id: SmishieldSignalId
    public let label: String
    public let detail: String
    public let evidence: [String]
}

public struct SmishieldUrlMatch: Codable, Sendable, Equatable {
    public let url: String
    public let domain: String
    public let shortened: Bool
}

public struct SmishieldExplanation: Codable, Sendable {
    public let verdict: String
    public let label: String
    public let isSpam: Bool
    public let probability: Double
    public let confidence: Double
    public let confidenceFormatted: String
    public let logit: Double
    public let threshold: Double
    public let summary: String
    public let signals: [SmishieldSignal]
    public let spamTerms: [SmishieldFeatureContribution]
    public let hamTerms: [SmishieldFeatureContribution]
    public let score: SmishieldScore
}

public enum SmishieldFilterDecision: String, Codable, Sendable {
    case allow
    case junk
}

// MARK: - Compiled Regex Constants

private enum RegexStore {
    static let nonSpace = "[^ \t\n\r\u{0C}\u{0B}]"
    static let tlds = "(?:com|net|org|info|biz|co|uk|ly|gl|gd|cc|gy|at|io|me|link|ink|id|in|ae|one|us|xyz|top|ru|cn)"
    static let urlPattern =
        "(?:https?://|www\\.)\(nonSpace)+" +
        "|(?<![a-z0-9.-])(?:[a-z0-9-]+\\.)+\(tlds)(?![a-z0-9-])(?:/\(nonSpace)*)?"
    static let tokenPattern = "(\(urlPattern))|([£$€])|([a-z0-9]+)"

    static func compile(_ pattern: String, options: NSRegularExpression.Options = []) -> NSRegularExpression {
        // Patterns are compile-time constants tested by SmishieldCoreTests.
        try! NSRegularExpression(pattern: pattern, options: options)
    }

    static let tokenRegex = compile(tokenPattern)
    static let urlRegex = compile(urlPattern)
    static let schemeRegex = compile("^https?://")
    static let wwwRegex = compile("^www\\.")
    static let trailingNonAlnumRegex = compile("[^a-z0-9]+$")

    static let urgencyPatterns: [NSRegularExpression] = [
        compile("within [0-9]+ ?(?:hours?|hrs?|mins?|minutes?|days?)(?![a-z])"),
        compile("valid (?:for )?(?:only )?[0-9]+ ?(?:hours?|hrs?|mins?|minutes?|days?)(?![a-z])"),
    ]

    static let moneyPatterns: [NSRegularExpression] = [
        compile("[£$€] ?[0-9][0-9,.]*"),
        compile("[0-9][0-9,.]* ?(?:pounds|dollars|euros|usd|gbp)"),
    ]

    static let premiumPatterns: [NSRegularExpression] = [
        compile("(?<![0-9])09[0-9]{8,9}(?![0-9])"),
        compile("(?<![0-9])087[0-9]{7,8}(?![0-9])"),
        compile("(?:text|txt|send|reply|sms)(?: [a-z0-9]+){0,3} to [0-9]{4,6}(?![0-9])"),
        compile("[0-9]+p ?(?:/|per) ?(?:msg|min|text|sms|wk|week)"),
    ]

    static let numericSenderRegex = compile("^\\+?[0-9 ()-]+$")
    static let emailSenderRegex = compile("^[^@\\s]+@[^@\\s]+\\.[a-z]{2,}$", options: [.caseInsensitive])
    static let mixedAlnumRegex = compile("[a-z][0-9]|[0-9][a-z]", options: [.caseInsensitive])
    static let lookalikeDigitRegex = compile("[01345]")
    static let nonDigitRegex = compile("[^0-9]")

    static let urgencyPhrases: [String] = [
        "act now", "limited time", "urgent", "urgently", "immediately", "right away", "asap",
        "expires", "expiring", "expire", "expired", "final notice", "final attempt", "last chance",
        "today only", "hurry", "don't miss", "dont miss", "now or never", "respond now", "call now",
        "reply now", "claim now", "click now", "action required", "deadline", "before midnight",
        "ends tonight", "ends today",
    ]

    static let prizePhrases: [String] = [
        "won", "win", "winner", "winning", "prize", "claim", "cash", "reward", "free", "bonus",
        "gift card", "giftcard", "voucher", "award", "jackpot", "lottery", "congratulations",
        "congrats", "selected", "guaranteed", "refund", "rebate", "loan", "cashback",
    ]

    static let accountPhrases: [String] = [
        "verify", "verification", "account", "suspended", "locked", "blocked", "password", "pin",
        "login", "log in", "sign in", "bank", "unpaid", "overdue", "payment", "confirm your",
        "update your", "security alert", "unusual activity", "delivery", "parcel", "package",
        "redelivery", "customs fee", "toll", "tax",
    ]

    static let urgencyPhraseRegexes: [(String, NSRegularExpression)] = compilePhrases(urgencyPhrases)
    static let prizePhraseRegexes: [(String, NSRegularExpression)] = compilePhrases(prizePhrases)
    static let accountPhraseRegexes: [(String, NSRegularExpression)] = compilePhrases(accountPhrases)

    private static func compilePhrases(_ phrases: [String]) -> [(String, NSRegularExpression)] {
        phrases.map { phrase in
            let escaped = NSRegularExpression.escapedPattern(for: phrase)
            return (phrase, compile("(?<![a-z])\(escaped)(?![a-z])"))
        }
    }
}

// MARK: - Input normaliser (identical to train.py and src/normalize.ts)

public enum SmishieldNormalizer {
    private static let zeroWidth: CharacterSet = {
        var set = CharacterSet()
        let scalars: [UInt32] = [
            0x00AD, 0x034F, 0x061C, 0x115F, 0x1160, 0x17B4, 0x17B5,
            0xFEFF,
        ]
        for s in scalars { if let u = UnicodeScalar(s) { set.insert(u) } }
        for s in 0x180B...0x180F { if let u = UnicodeScalar(s) { set.insert(u) } }
        for s in 0x200B...0x200F { if let u = UnicodeScalar(s) { set.insert(u) } }
        for s in 0x202A...0x202E { if let u = UnicodeScalar(s) { set.insert(u) } }
        for s in 0x2060...0x206F { if let u = UnicodeScalar(s) { set.insert(u) } }
        for s in 0xFFF9...0xFFFB { if let u = UnicodeScalar(s) { set.insert(u) } }
        return set
    }()

    private static let lookalike: [Character: Character] = [
        "\u{0430}": "a", "\u{0410}": "A",
        "\u{0435}": "e", "\u{0415}": "E",
        "\u{043E}": "o", "\u{041E}": "O",
        "\u{0440}": "p", "\u{0420}": "P",
        "\u{0441}": "c", "\u{0421}": "C",
        "\u{0445}": "x", "\u{0425}": "X",
        "\u{0443}": "y", "\u{0423}": "Y",
        "\u{0456}": "i", "\u{0406}": "I",
        "\u{0455}": "s", "\u{0405}": "S",
        "\u{0412}": "B", "\u{041D}": "H", "\u{041C}": "M", "\u{0422}": "T", "\u{041A}": "K",
        "\u{03B1}": "a", "\u{03B5}": "e", "\u{03BF}": "o", "\u{03C1}": "p", "\u{03C5}": "y",
        "\u{03BD}": "v", "\u{03BA}": "k",
    ]

    private static let leet: [Character: Character] = [
        "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s",
    ]

    private static let spacedRegex = try! NSRegularExpression(
        pattern: "(?<![a-z0-9])(?:[a-z] ){2,}[a-z](?![a-z0-9])"
    )

    public static func normalizeInput(_ text: String) -> String {
        var t = text.precomposedStringWithCompatibilityMapping // NFKC
        t = String(t.unicodeScalars.filter { !zeroWidth.contains($0) })
        t = foldLookalikes(t)
        t = restoreLinks(t)
        t = t.lowercased()
        t = collapseSpacedLetters(t)
        return t
    }

    public static func decodeLeetToken(_ token: String) -> String {
        String(token.map { leet[$0] ?? $0 })
    }

    public static func canonicalizeToken(_ token: String, vocabulary: [String: Int]) -> String {
        if vocabulary[token] != nil || token.hasPrefix("__") { return token }
        let letters = token.filter { $0 >= "a" && $0 <= "z" }.count
        // Short SMS forms such as "4t" must not become "at".
        if letters < 2 || token.count < 4 { return token }
        let decoded = decodeLeetToken(token)
        if decoded != token && vocabulary[decoded] != nil { return decoded }
        return token
    }

    private static func foldLookalikes(_ text: String) -> String {
        var out = ""
        out.reserveCapacity(text.count)
        for ch in text {
            if let scalar = ch.unicodeScalars.first, ch.unicodeScalars.count == 1 {
                let v = scalar.value
                if v >= 0xFF01 && v <= 0xFF5E, let folded = UnicodeScalar(v - 0xFEE0) {
                    out.append(Character(folded))
                    continue
                }
            }
            out.append(lookalike[ch] ?? ch)
        }
        return out
    }

    private static func restoreLinks(_ text: String) -> String {
        var t = text
        t = t.replacingOccurrences(of: "hxxps://", with: "https://", options: .caseInsensitive)
        t = t.replacingOccurrences(of: "hxxp://", with: "http://", options: .caseInsensitive)
        t = t.replacingOccurrences(of: "[.]", with: ".")
        t = t.replacingOccurrences(of: "(.)", with: ".")
        t = t.replacingOccurrences(of: "{.}", with: ".")
        t = t.replacingOccurrences(of: "[dot]", with: ".", options: .caseInsensitive)
        t = t.replacingOccurrences(of: "(dot)", with: ".", options: .caseInsensitive)
        return t
    }

    private static func collapseSpacedLetters(_ text: String) -> String {
        let ns = text as NSString
        let full = NSRange(location: 0, length: ns.length)
        let matches = spacedRegex.matches(in: text, options: [], range: full)
        if matches.isEmpty { return text }
        var result = ""
        var last = 0
        for m in matches {
            if m.range.location > last {
                result += ns.substring(with: NSRange(location: last, length: m.range.location - last))
            }
            result += ns.substring(with: m.range).replacingOccurrences(of: " ", with: "")
            last = m.range.location + m.range.length
        }
        if last < ns.length {
            result += ns.substring(from: last)
        }
        return result
    }
}

// MARK: - Classifier

public final class SmishieldClassifier: Sendable {
    public let model: SmishieldModelFile
    private let vocabIndex: [String: Int]
    private let shortenerSet: Set<String>

    public init(model: SmishieldModelFile) throws {
        guard model.format == "smishield-tfidf-logreg" else {
            throw SmishieldError.invalidFormat(model.format)
        }
        let n = model.vocabulary.count
        guard model.idf.count == n && model.coef.count == n else {
            throw SmishieldError.arrayLengthMismatch(
                vocab: n,
                idf: model.idf.count,
                coef: model.coef.count
            )
        }
        guard model.tfidf.norm == "l2" else {
            throw SmishieldError.unsupportedNorm(model.tfidf.norm)
        }

        var index = [String: Int](minimumCapacity: n)
        for (i, term) in model.vocabulary.enumerated() {
            index[term] = i
        }
        self.model = model
        self.vocabIndex = index
        self.shortenerSet = Set(model.tokenizer.shortenerDomains)
    }

    public convenience init(data: Data) throws {
        let decoded = try JSONDecoder().decode(SmishieldModelFile.self, from: data)
        try self.init(model: decoded)
    }

    public convenience init(contentsOf url: URL) throws {
        let data = try Data(contentsOf: url)
        try self.init(data: data)
    }

    // MARK: - Tokenization (identical to train.py and src/tokenizer.ts)

    public static func urlDomain(_ url: String) -> String {
        var d = replace(url, regex: RegexStore.schemeRegex, with: "")
        d = replace(d, regex: RegexStore.wwwRegex, with: "")
        if let slash = d.firstIndex(of: "/") {
            d = String(d[..<slash])
        }
        if let query = d.firstIndex(of: "?") {
            d = String(d[..<query])
        }
        return replace(d, regex: RegexStore.trailingNonAlnumRegex, with: "")
    }

    public func isShortenerDomain(_ domain: String) -> Bool {
        shortenerSet.contains(domain)
    }

    public func tokenize(_ text: String) -> [String] {
        let lowered = SmishieldNormalizer.normalizeInput(text)
        let ns = lowered as NSString
        let fullRange = NSRange(location: 0, length: ns.length)
        let matches = RegexStore.tokenRegex.matches(in: lowered, options: [], range: fullRange)

        var tokens: [String] = []
        tokens.reserveCapacity(matches.count)

        let minDigits = model.tokenizer.longNumberMinDigits
        let urlTok = model.tokenizer.urlToken
        let shortUrlTok = model.tokenizer.shortUrlToken
        let currencyTok = model.tokenizer.currencyToken
        let longNumTok = model.tokenizer.longNumberToken

        for match in matches {
            let urlRange = match.range(at: 1)
            if urlRange.location != NSNotFound {
                let url = ns.substring(with: urlRange)
                tokens.append(urlTok)
                if isShortenerDomain(Self.urlDomain(url)) {
                    tokens.append(shortUrlTok)
                }
                continue
            }
            let currencyRange = match.range(at: 2)
            if currencyRange.location != NSNotFound {
                tokens.append(currencyTok)
                continue
            }
            let wordRange = match.range(at: 3)
            if wordRange.location != NSNotFound {
                let word = ns.substring(with: wordRange)
                if word.count >= minDigits && Self.isAllAsciiDigits(word) {
                    tokens.append(longNumTok)
                } else {
                    tokens.append(word)
                }
            }
        }
        return tokens
    }

    public func analyze(_ text: String) -> [String] {
        let toks = tokenize(text)
        let maxN = model.tokenizer.ngramRange.count >= 2 ? model.tokenizer.ngramRange[1] : 1
        guard maxN >= 2, toks.count >= 2 else {
            return toks
        }
        var grams = toks
        grams.reserveCapacity(toks.count * 2 - 1)
        for i in 0..<(toks.count - 1) {
            grams.append("\(toks[i]) \(toks[i + 1])")
        }
        return grams
    }

    private func scoringGrams(_ text: String) -> [String] {
        let toks = tokenize(text).map { SmishieldNormalizer.canonicalizeToken($0, vocabulary: vocabIndex) }
        let maxN = model.tokenizer.ngramRange.count >= 2 ? model.tokenizer.ngramRange[1] : 1
        guard maxN >= 2, toks.count >= 2 else { return toks }
        var grams = toks
        grams.reserveCapacity(toks.count * 2 - 1)
        for i in 0..<(toks.count - 1) {
            grams.append("\(toks[i]) \(toks[i + 1])")
        }
        return grams
    }

    public func findUrls(_ text: String) -> [SmishieldUrlMatch] {
        let lowered = SmishieldNormalizer.normalizeInput(text)
        let ns = lowered as NSString
        let fullRange = NSRange(location: 0, length: ns.length)
        return RegexStore.urlRegex.matches(in: lowered, options: [], range: fullRange).map { match in
            let url = ns.substring(with: match.range)
            let domain = Self.urlDomain(url)
            return SmishieldUrlMatch(url: url, domain: domain, shortened: isShortenerDomain(domain))
        }
    }

    // MARK: - TF-IDF + Logistic Regression

    public func vectorize(_ text: String) -> [Int: Double] {
        var counts: [Int: Int] = [:]
        for gram in scoringGrams(text) {
            if let idx = vocabIndex[gram] {
                counts[idx, default: 0] += 1
            }
        }
        guard !counts.isEmpty else { return [:] }

        var vec = [Int: Double](minimumCapacity: counts.count)
        var sumSq = 0.0
        let sublinear = model.tfidf.sublinearTf
        for (idx, tf) in counts {
            let t = sublinear ? (1.0 + Foundation.log(Double(tf))) : Double(tf)
            let w = t * model.idf[idx]
            vec[idx] = w
            sumSq += w * w
        }
        let norm = Foundation.sqrt(sumSq)
        if norm > 0 {
            for (idx, w) in vec {
                vec[idx] = w / norm
            }
        }
        return vec
    }

    public static func sigmoid(_ z: Double) -> Double {
        if z >= 0 {
            return 1.0 / (1.0 + Foundation.exp(-z))
        }
        let e = Foundation.exp(z)
        return e / (1.0 + e)
    }

    public func score(_ text: String, threshold overrideThreshold: Double? = nil) throws -> SmishieldScore {
        let threshold = overrideThreshold ?? model.threshold
        guard threshold.isFinite && threshold >= 0.0 && threshold <= 1.0 else {
            throw SmishieldError.invalidThreshold(threshold)
        }

        let vec = vectorize(text)
        var logit = model.intercept
        var contributions: [SmishieldFeatureContribution] = []
        contributions.reserveCapacity(vec.count)

        for (idx, w) in vec {
            let c = model.coef[idx]
            let contrib = w * c
            logit += contrib
            let term = model.vocabulary[idx]
            contributions.append(
                SmishieldFeatureContribution(
                    term: term,
                    displayTerm: describeTerm(term),
                    weight: w,
                    coef: c,
                    contribution: contrib
                )
            )
        }

        contributions.sort { lhs, rhs in
            let la = abs(lhs.contribution)
            let ra = abs(rhs.contribution)
            if la != ra { return la > ra }
            return lhs.term < rhs.term
        }

        let probability = Self.sigmoid(logit)
        let isSpam = probability >= threshold
        return SmishieldScore(
            label: isSpam ? "spam" : "ham",
            isSpam: isSpam,
            probability: probability,
            confidence: isSpam ? probability : (1.0 - probability),
            logit: logit,
            threshold: threshold,
            contributions: contributions
        )
    }

    // MARK: - Plain-English Signals & Explanation

    public func describeTerm(_ term: String) -> String {
        let urlTok = model.tokenizer.urlToken
        let shortTok = model.tokenizer.shortUrlToken
        let curTok = model.tokenizer.currencyToken
        let numTok = model.tokenizer.longNumberToken

        return term.split(separator: " ").map { part -> String in
            let s = String(part)
            if s == urlTok { return "[link]" }
            if s == shortTok { return "[short link]" }
            if s == curTok { return "[£/$/€]" }
            if s == numTok { return "[phone number/short code]" }
            return s
        }.joined(separator: " ")
    }

    public static func formatConfidence(_ p: Double) -> String {
        let r = Int((p * 100.0).rounded())
        return r >= 100 ? ">99%" : "\(r)%"
    }

    public static func senderSignal(_ sender: String) -> SmishieldSignal? {
        let s = sender.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !s.isEmpty else { return nil }

        let digits = replace(s, regex: RegexStore.nonDigitRegex, with: "")
        let isNumeric = matches(s, regex: RegexStore.numericSenderRegex)
        var evidence: [String] = []

        if matches(s, regex: RegexStore.emailSenderRegex) {
            evidence.append("sent from an email address (email-to-SMS gateways are common for bulk spam)")
        } else if isNumeric && digits.count >= 4 && digits.count <= 6 {
            evidence.append("short code \(digits) (used for bulk and premium-rate messaging)")
        } else if isNumeric && (digits.count > 15 || (digits.count > 0 && digits.count < 4)) {
            evidence.append("number has an unusual length (\(digits.count) digits)")
        } else if !isNumeric && matches(s, regex: RegexStore.mixedAlnumRegex) && matches(s, regex: RegexStore.lookalikeDigitRegex) {
            evidence.append("\"\(s)\" mixes letters and look-alike digits, as in brand impersonation (e.g. AMAZ0N)")
        }

        guard !evidence.isEmpty else { return nil }
        return SmishieldSignal(
            id: .suspiciousSender,
            label: "Suspicious sender pattern",
            detail: evidence.joined(separator: "; "),
            evidence: [s]
        )
    }

    public func detectSignals(_ text: String, sender: String = "") -> [SmishieldSignal] {
        let lower = SmishieldNormalizer.normalizeInput(text)
        var signals: [SmishieldSignal] = []

        let urls = findUrls(text)
        let short = urls.filter { $0.shortened }
        if !short.isEmpty {
            let domains = Self.uniqueOrdered(short.map(\.domain)).joined(separator: ", ")
            signals.append(
                SmishieldSignal(
                    id: .shortenedUrl,
                    label: "Shortened URL",
                    detail: "link shortener (\(domains)) hides the real destination",
                    evidence: short.map(\.url)
                )
            )
        }

        let plain = urls.filter { !$0.shortened }
        if !plain.isEmpty {
            let domains = Self.uniqueOrdered(plain.map(\.domain)).joined(separator: ", ")
            signals.append(
                SmishieldSignal(
                    id: .link,
                    label: "Contains a link",
                    detail: "links to \(domains); check it before tapping",
                    evidence: plain.map(\.url)
                )
            )
        }

        let urgency = Self.findPhrases(lower, RegexStore.urgencyPhraseRegexes)
            + Self.findPatterns(lower, RegexStore.urgencyPatterns)
        if !urgency.isEmpty {
            signals.append(
                SmishieldSignal(
                    id: .urgency,
                    label: "Urgency language",
                    detail: "pressure to act quickly: \(Self.quoteList(urgency))",
                    evidence: urgency
                )
            )
        }

        let prize = Self.findPhrases(lower, RegexStore.prizePhraseRegexes)
            + Self.findPatterns(lower, RegexStore.moneyPatterns)
        if !prize.isEmpty {
            signals.append(
                SmishieldSignal(
                    id: .prizeMoney,
                    label: "Prize / money language",
                    detail: "promises of money or prizes: \(Self.quoteList(prize))",
                    evidence: prize
                )
            )
        }

        let account = Self.findPhrases(lower, RegexStore.accountPhraseRegexes)
        if !account.isEmpty {
            signals.append(
                SmishieldSignal(
                    id: .accountSecurity,
                    label: "Account / payment / delivery language",
                    detail: "common smishing lures: \(Self.quoteList(account))",
                    evidence: account
                )
            )
        }

        let premium = Self.findPatterns(lower, RegexStore.premiumPatterns)
        if !premium.isEmpty {
            signals.append(
                SmishieldSignal(
                    id: .premiumNumber,
                    label: "Premium-rate number or short code",
                    detail: "asks you to call or text a paid or bulk-messaging number: \(Self.quoteList(premium))",
                    evidence: premium
                )
            )
        }

        if let senderSig = Self.senderSignal(sender) {
            signals.append(senderSig)
        }

        return signals
    }

    public func classify(
        _ text: String,
        sender: String = "",
        threshold overrideThreshold: Double? = nil
    ) throws -> SmishieldExplanation {
        let s = try score(text, threshold: overrideThreshold)
        let signals = detectSignals(text, sender: sender)
        let spamTerms = Array(s.contributions.filter { $0.contribution > 0 }.prefix(5))
        let hamTerms = Array(s.contributions.filter { $0.contribution < 0 }.prefix(5))
        let pct = Self.formatConfidence(s.confidence)

        let termText: ([SmishieldFeatureContribution]) -> String = { terms in
            terms.prefix(4).map { "\"\($0.displayTerm)\"" }.joined(separator: ", ")
        }
        let signalText = signals.map { sig -> String in
            guard let first = sig.label.first else { return sig.label }
            return first.lowercased() + sig.label.dropFirst()
        }

        var summary: String
        if s.isSpam {
            var reasons = signalText
            if !spamTerms.isEmpty {
                reasons.append("wording the model associates with spam (\(termText(spamTerms)))")
            }
            summary = "Likely spam/smishing (\(pct) confidence). "
                + (reasons.isEmpty ? "" : "Main signals: \(Self.joinNatural(reasons)).")
        } else {
            summary = "Likely legitimate (\(pct) confidence). "
                + (hamTerms.isEmpty
                    ? "The model found little that resembles known spam."
                    : "The wording resembles ordinary personal messages (\(termText(hamTerms))).")
            if !signals.isEmpty {
                summary += " However, some warning signs are present (\(Self.joinNatural(signalText))); "
                    + "the model's score stayed below the spam threshold, so still be careful with links and requests."
            }
        }

        return SmishieldExplanation(
            verdict: s.isSpam ? "likely_spam" : "likely_legitimate",
            label: s.label,
            isSpam: s.isSpam,
            probability: s.probability,
            confidence: s.confidence,
            confidenceFormatted: pct,
            logit: s.logit,
            threshold: s.threshold,
            summary: summary.trimmingCharacters(in: .whitespaces),
            signals: signals,
            spamTerms: spamTerms,
            hamTerms: hamTerms,
            score: s
        )
    }

    /// Maps a message body to an offline iOS message filter decision (`.junk` or `.allow`).
    public func evaluateFilterDecision(
        messageBody: String?,
        threshold overrideThreshold: Double? = nil
    ) -> SmishieldFilterDecision {
        guard let body = messageBody?.trimmingCharacters(in: .whitespacesAndNewlines),
              !body.isEmpty,
              let s = try? score(body, threshold: overrideThreshold)
        else {
            return .allow
        }
        return s.isSpam ? .junk : .allow
    }

    // MARK: - Private Helpers

    private static func isAllAsciiDigits(_ s: String) -> Bool {
        guard !s.isEmpty else { return false }
        for b in s.utf8 where b < 48 || b > 57 {
            return false
        }
        return true
    }

    private static func replace(_ s: String, regex: NSRegularExpression, with replacement: String) -> String {
        let range = NSRange(location: 0, length: (s as NSString).length)
        return regex.stringByReplacingMatches(in: s, options: [], range: range, withTemplate: replacement)
    }

    private static func matches(_ s: String, regex: NSRegularExpression) -> Bool {
        let range = NSRange(location: 0, length: (s as NSString).length)
        return regex.firstMatch(in: s, options: [], range: range) != nil
    }

    private static func findPhrases(_ lower: String, _ phrases: [(String, NSRegularExpression)]) -> [String] {
        let range = NSRange(location: 0, length: (lower as NSString).length)
        var found: [String] = []
        for (phrase, re) in phrases {
            if re.firstMatch(in: lower, options: [], range: range) != nil {
                found.append(phrase)
            }
        }
        return found
    }

    private static func findPatterns(_ lower: String, _ patterns: [NSRegularExpression]) -> [String] {
        let ns = lower as NSString
        let range = NSRange(location: 0, length: ns.length)
        var seen = Set<String>()
        var ordered: [String] = []
        for re in patterns {
            for m in re.matches(in: lower, options: [], range: range) {
                let value = ns.substring(with: m.range).trimmingCharacters(in: .whitespacesAndNewlines)
                if seen.insert(value).inserted {
                    ordered.append(value)
                }
            }
        }
        return ordered
    }

    private static func uniqueOrdered(_ items: [String]) -> [String] {
        var seen = Set<String>()
        var result: [String] = []
        for item in items where seen.insert(item).inserted {
            result.append(item)
        }
        return result
    }

    private static func quoteList(_ items: [String], maxCount: Int = 4) -> String {
        let uniq = uniqueOrdered(items)
        let shown = uniq.prefix(maxCount).map { "\"\($0)\"" }.joined(separator: ", ")
        return uniq.count > maxCount ? "\(shown) and \(uniq.count - maxCount) more" : shown
    }

    private static func joinNatural(_ parts: [String]) -> String {
        guard parts.count > 1 else { return parts.first ?? "" }
        let head = parts.dropLast().joined(separator: ", ")
        return "\(head) and \(parts.last!)"
    }
}
