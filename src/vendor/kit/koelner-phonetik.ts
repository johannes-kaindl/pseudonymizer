// vendored from code-kit@0.148.0, src/ts/pure/koelner-phonetik.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Cologne phonetics (Kölner Phonetik, H. J. Postel 1969): a digit code under which German words that sound alike are equal
 *  (`Meyer`, `Meier`, `Mayr` → `67`). For matching names; `similarity` measures how close two strings are spelled.
 *
 *  Each word of a multi-part name is coded on its own and the codes are joined with one space (`Müller-Lüdenscheidt` →
 *  `657 52682`). Words are separated by anything that is not a letter; an apostrophe belongs to its word. `ä ö ü` and other accented
 *  letters count as their base letter, `ß` as `s`; letters that are still outside `a`–`z` then are skipped. A word without a code
 *  (only `h`, or no usable letter) is left out, so the result can be empty. New in code-kit (2026-12-23). Pure, linear time. */

const VOWELS = "aeijouy";

function digits(word: string, i: number): string {
  const c = word[i] ?? "";
  const prev = word[i - 1] ?? "";
  const next = word[i + 1] ?? "";
  // `"abc".includes("")` is true, so an absent neighbour must be ruled out first.
  const among = (ch: string, set: string): boolean => ch !== "" && set.includes(ch);
  if (VOWELS.includes(c)) return "0";
  switch (c) {
    case "b": return "1";
    case "p": return next === "h" ? "3" : "1";
    case "d": case "t": return among(next, "csz") ? "8" : "2";
    case "f": case "v": case "w": return "3";
    case "g": case "k": case "q": return "4";
    case "c":
      if (i === 0) return among(next, "ahkloqrux") ? "4" : "8";
      return among(next, "ahkoqux") && !among(prev, "sz") ? "4" : "8";
    case "x": return among(prev, "ckq") ? "8" : "48";
    case "l": return "5";
    case "m": case "n": return "6";
    case "r": return "7";
    case "s": case "z": return "8";
    default: return ""; // h
  }
}

function codeWord(word: string): string {
  let out = "";
  let last = "";
  let first = true;
  for (let i = 0; i < word.length; i++) {
    for (const d of digits(word, i)) {
      // Repeats collapse before the zeros go, so `0` still separates two equal digits; only a leading `0` stays.
      if (d !== last && (d !== "0" || first)) out += d;
      last = d;
      first = false;
    }
  }
  return out;
}

export function koelnerPhonetik(wort: string): string {
  const folded = wort.toLowerCase().replace(/ß/g, "s").normalize("NFD").replace(/[\p{M}'’]/gu, "");
  return folded
    .split(/[^\p{L}]+/u)
    .map((w) => codeWord(w.replace(/[^a-z]/g, "")))
    .filter((c) => c !== "")
    .join(" ");
}
