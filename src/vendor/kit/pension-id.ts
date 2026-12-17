// vendored from code-kit@0.129.2, src/ts/pure/pension-id.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Origin: new in code-kit (Welle 48, Linie pseudo, task "Kennnummern erkennen und ohne Rückfrage ersetzen"). Nothing like it existed: measured 2026-12-17, `naehte_suche.py
// rentenversicherungsnummer sozialversicherungsnummer pruefziffer` found no check in the libraries and the plugins; `iban.ts` and `tax-id.ts` are the siblings.
//
// The German pension insurance number (Rentenversicherungsnummer, "RVNR", §147 SGB VI): twelve characters, written "15070649C103" or in groups "15 070649 C 103":
//   AA area number (two digits), TTMMJJ date of birth (six digits), B first letter of the birth name, SS serial number (two digits), P check digit.
// What is checked, after the public specification of the Deutsche Rentenversicherung (Datenaustausch-Verfahren, "Aufbau der Versicherungsnummer"):
//  - the shape above, the letter in A-Z (case does not matter, the result carries it upper-case), the day 01-31 and the month 01-12 of the date of birth;
//  - the check digit: the letter becomes its position in the alphabet as two digits (A = 01 … Z = 26), so the number before the check digit has twelve digits; they are weighted
//    2, 1, 2, 5, 7, 1, 2, 1, 2, 1, 2, 1, every product is reduced to its digit sum, and the sum modulo 10 is the check digit.
// What is NOT checked: the area number against the list of issuing offices (a closed list that changes), whether the day exists in that month, that the number was ever issued. A valid
// result means "not a typo and not any twelve characters": about one candidate in ten passes the check digit by chance, the shape rules the rest out.
//
// Accepted spelling: no separators, or single ASCII spaces, no-break spaces or hyphens between the groups 2-6-1-2-1 (the serial and the check digit may stand together: "C103"). Nothing throws.

/** Why an input is no pension insurance number: `shape`, `date` (day or month impossible), `checksum`. Checked in that order. */
export type PensionIdFailure = "shape" | "date" | "checksum";

export type PensionIdCheck = { valid: true; id: string } | { valid: false; reason: PensionIdFailure };

const WEIGHTS = [2, 1, 2, 5, 7, 1, 2, 1, 2, 1, 2, 1] as const;
const SHAPE = /^([0-9]{2})[ \u00a0-]?([0-9]{6})[ \u00a0-]?([A-Za-z])[ \u00a0-]?([0-9]{2})[ \u00a0-]?([0-9])$/;

const digitSum = (n: number): number => (n >= 10 ? Math.floor(n / 10) + (n % 10) : n);

/** The check digit for the twelve digits in front of it (letter already written as two digits). */
export function pensionIdCheckDigit(twelveDigits: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += digitSum((twelveDigits.charCodeAt(i) - 48) * (WEIGHTS[i] ?? 0));
  return sum % 10;
}

/** Checks `text` as a pension insurance number. Never throws. */
export function checkPensionId(text: string): PensionIdCheck {
  if (typeof text !== "string" || text.length > 18) return { valid: false, reason: "shape" };
  const m = SHAPE.exec(text);
  if (m === null) return { valid: false, reason: "shape" };
  const [, area = "", date = "", letterRaw = "", serial = "", check = ""] = m;
  const day = Number(date.slice(0, 2));
  const month = Number(date.slice(2, 4));
  if (day < 1 || day > 31 || month < 1 || month > 12) return { valid: false, reason: "date" };
  const letter = letterRaw.toUpperCase();
  const position = letter.charCodeAt(0) - 64;
  if (position < 1 || position > 26) return { valid: false, reason: "shape" };
  const digits = `${area}${date}${String(position).padStart(2, "0")}${serial}`;
  if (pensionIdCheckDigit(digits) !== Number(check)) return { valid: false, reason: "checksum" };
  return { valid: true, id: `${area}${date}${letter}${serial}${check}` };
}

/** True when `text` is a valid pension insurance number. */
export const isValidPensionId = (text: string): boolean => checkPensionId(text).valid;
