// vendored from code-kit@0.129.2, src/ts/pure/tax-id.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Origin: new in code-kit (Welle 48, Linie pseudo, task "Kennnummern erkennen und ohne Rückfrage ersetzen"). Nothing like it existed: measured 2026-12-17, `naehte_suche.py steuer-id
// steuernummer identifikationsnummer pruefziffer` found no German tax-ID check in the libraries and the plugins; `iban.ts` is the sibling for the IBAN.
//
// The German tax identification number (steuerliche Identifikationsnummer, "Steuer-ID", §139b AO): eleven digits, written "65929970489" or in groups "65 929 970 489". What is checked, after the
// public specification of the Bundeszentralamt für Steuern:
//  - eleven digits, the first one not 0;
//  - among the first ten digits exactly one digit stands two or three times and every other digit at most once (so at least one digit of 0-9 is missing); a digit that stands three times does not
//    stand three times in a row;
//  - the eleventh digit is the check digit by ISO 7064 MOD 11,10 over the first ten (product 10; per digit: sum = (digit + product) mod 10, 0 counts as 10; product = (2 × sum) mod 11; check = 11 - product, 10 counts as 0).
// What is NOT checked: that the number was ever issued. A valid result means "not a typo and not any eleven digits", nothing more: about one run of eleven digits in fifty passes by chance.
//
// Accepted spelling: digits only, or groups of 2-3-3-3 separated by single ASCII spaces, no-break spaces or hyphens, or no separator at all. Nothing throws: a non-string is a failure value.

/** Why an input is no tax ID: `shape` (not eleven digits in the accepted groups, or first digit 0), `digits` (the distribution rule), `checksum`. Checked in that order. */
export type TaxIdFailure = "shape" | "digits" | "checksum";

export type TaxIdCheck = { valid: true; id: string } | { valid: false; reason: TaxIdFailure };

const SHAPE = /^([0-9]{2})([ \u00a0-]?)([0-9]{3})\2([0-9]{3})\2([0-9]{3})$|^[0-9]{11}$/;

/** The check digit for the first ten digits (ISO 7064 MOD 11,10). */
export function taxIdCheckDigit(first10: string): number {
  let product = 10;
  for (let i = 0; i < 10; i++) {
    let sum = (first10.charCodeAt(i) - 48 + product) % 10;
    if (sum === 0) sum = 10;
    product = (sum * 2) % 11;
  }
  const check = 11 - product;
  return check === 10 ? 0 : check;
}

/** The distribution rule on the first ten digits. */
function digitsPlausible(first10: string): boolean {
  const count = new Array<number>(10).fill(0);
  for (let i = 0; i < 10; i++) {
    const d = first10.charCodeAt(i) - 48;
    count[d] = (count[d] ?? 0) + 1;
  }
  const repeated = count.filter((n) => n > 1);
  if (repeated.length !== 1) return false;
  const times = repeated[0] ?? 0;
  if (times > 3) return false;
  if (times === 3) {
    const digit = count.findIndex((n) => n === 3);
    const ch = String.fromCharCode(48 + digit);
    if (first10.includes(ch + ch + ch)) return false;
  }
  return true;
}

/** Checks `text` as a tax ID. Never throws. */
export function checkTaxId(text: string): TaxIdCheck {
  if (typeof text !== "string" || text.length > 14 || !SHAPE.test(text)) return { valid: false, reason: "shape" };
  const id = text.replace(/[ \u00a0-]/g, "");
  if (id.charAt(0) === "0") return { valid: false, reason: "shape" };
  const first10 = id.slice(0, 10);
  if (!digitsPlausible(first10)) return { valid: false, reason: "digits" };
  if (taxIdCheckDigit(first10) !== id.charCodeAt(10) - 48) return { valid: false, reason: "checksum" };
  return { valid: true, id };
}

/** True when `text` is a valid tax ID. */
export const isValidTaxId = (text: string): boolean => checkTaxId(text).valid;
