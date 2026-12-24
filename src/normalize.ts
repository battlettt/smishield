// Input normaliser for the shared scoring path. TypeScript, Python (train.py)
// and Swift (SmishieldClassifier.swift) must stay identical.
//
// Clean SMS Spam Collection text is left unchanged, so training-time parity
// still holds. The steps undo common evasions: invisible characters, look-alike
// letters, spaced-out words, obfuscated links, and leetspeak digits inside words.

const ZERO_WIDTH = /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\uFFF9-\uFFFB]/g;

/** Look-alike letters folded to ASCII. Latin letters with diacritics are left
 *  alone: the training messages contain characters such as ü, and folding those
 *  would change tokens the model already knows. */
const LOOKALIKE: Record<string, string> = {
  "\u0430": "a", "\u0410": "A", // Cyrillic a
  "\u0435": "e", "\u0415": "E",
  "\u043E": "o", "\u041E": "O",
  "\u0440": "p", "\u0420": "P",
  "\u0441": "c", "\u0421": "C",
  "\u0445": "x", "\u0425": "X",
  "\u0443": "y", "\u0423": "Y",
  "\u0456": "i", "\u0406": "I", // Ukrainian i
  "\u0455": "s", "\u0405": "S",
  "\u0412": "B", "\u041D": "H", "\u041C": "M", "\u0422": "T", "\u041A": "K",
  "\u03B1": "a", "\u03B5": "e", "\u03BF": "o", "\u03C1": "p", "\u03C5": "y",
  "\u03BD": "v", "\u03BA": "k",
};

export const LEET: Record<string, string> = {
  "0": "o",
  "1": "i",
  "3": "e",
  "4": "a",
  "5": "s",
  "7": "t",
  "@": "a",
  "$": "s",
};

function foldLookalikes(text: string): string {
  let out = "";
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if (code >= 0xff01 && code <= 0xff5e) {
      out += String.fromCharCode(code - 0xfee0); // fullwidth ASCII
      continue;
    }
    out += LOOKALIKE[ch] ?? ch;
  }
  return out;
}

function restoreLinks(text: string): string {
  return text
    .replace(/hxxps:\/\//gi, "https://")
    .replace(/hxxp:\/\//gi, "http://")
    .replace(/\[\.\]/g, ".")
    .replace(/\(\.\)/g, ".")
    .replace(/\{\.\}/g, ".")
    .replace(/\[dot\]/gi, ".")
    .replace(/\(dot\)/gi, ".");
}

/** Join runs of three or more single letters separated by spaces: "f r e e" -> "free". */
function collapseSpacedLetters(text: string): string {
  return text.replace(/(?<![a-z0-9])(?:[a-z] ){2,}[a-z](?![a-z0-9])/g, (m) => m.replace(/ /g, ""));
}

/** Map leetspeak digits to letters. Used only when the decoded form is in the vocabulary. */
export function decodeLeetToken(token: string): string {
  let out = "";
  for (const ch of token) out += LEET[ch] ?? ch;
  return out;
}

/**
 * If a token is unknown but its leetspeak decoding is a known model term, use the
 * decoded term. Known tokens such as "1st", "no1" and "150p" stay as they are.
 */
export function canonicalizeToken(token: string, vocabulary: Map<string, number>): string {
  if (vocabulary.has(token) || token.startsWith("__")) return token;
  const letters = (token.match(/[a-z]/g) ?? []).length;
  // Short SMS forms such as "4t" must not become "at".
  if (letters < 2 || token.length < 4) return token;
  const decoded = decodeLeetToken(token);
  if (decoded !== token && vocabulary.has(decoded)) return decoded;
  return token;
}

/** Shared input normaliser. Safe to call on already-clean text. */
export function normalizeInput(text: string): string {
  let t = text.normalize("NFKC");
  t = t.replace(ZERO_WIDTH, "");
  t = foldLookalikes(t);
  t = restoreLinks(t);
  t = t.toLowerCase();
  t = collapseSpacedLetters(t);
  return t;
}

/** True when the normaliser changed the characters the model will read. */
export function wasNormalized(text: string): boolean {
  return normalizeInput(text) !== text.toLowerCase();
}

const DISGUISE_LOOKALIKE: Record<string, string> = {
  a: "\u0430", // Cyrillic a
  e: "\u0435", // Cyrillic e
  o: "\u043E", // Cyrillic o
  p: "\u0440", // Cyrillic p
  c: "\u0441", // Cyrillic c
  i: "\u0456", // Ukrainian i
  s: "\u0455", // Cyrillic s
  A: "\u0410",
  E: "\u0415",
  O: "\u041E",
  P: "\u0420",
  C: "\u0421",
};

/**
 * Disguises a message using Cyrillic look-alike letters and zero-width spaces
 * (matching python/robustness.py evasions). To human eyes the text still reads
 * normally, while an un-normalised tokenizer misses the disguised tokens and
 * normalizeInput() restores them completely.
 */
export function disguiseMessage(text: string): string {
  // Replace look-alike Latin letters with Cyrillic homoglyphs and insert
  // zero-width spaces inside long digit runs and key words so plain tokenisation
  // fails to recognise both vocabulary words and __longnum__ tokens.
  const ZW = "\u200B";
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    const mapped = DISGUISE_LOOKALIKE[ch] ?? ch;
    out += mapped;
    const next = text[i + 1];
    if (next !== undefined && /[a-zA-Z0-9]/.test(ch) && /[a-zA-Z0-9]/.test(next)) {
      // Insert zero-width space between pairs of digits/letters so every token
      // splits under plain tokenisation while remaining visually identical.
      if (/[0-9]/.test(ch) && /[0-9]/.test(next)) {
        out += ZW;
      } else if (i % 2 === 0 && mapped === ch) {
        out += ZW;
      }
    }
  }
  return out;
}

/** Counts invisible zero-width characters and Cyrillic/Greek homoglyphs in text. */
export function countDisguiseChars(text: string): { zeroWidth: number; lookalikes: number } {
  const zeroWidth = (text.match(ZERO_WIDTH) ?? []).length;
  let lookalikes = 0;
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if ((code >= 0xff01 && code <= 0xff5e) || LOOKALIKE[ch] !== undefined) lookalikes += 1;
  }
  return { zeroWidth, lookalikes };
}
