// vendored from obsidian-kit@0.164.4, src/apps/pseudonymizer/core/identifiers.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Kennnummern in einem Notiztext finden: IBAN, Steuer-ID, Rentenversicherungsnummer mit gültiger Prüfziffer, nur in Bereichen, in denen `transform` ersetzen würde (`restoreZones`: nicht in Code, Kommentar,
// Link-Ziel, URL, Wikilink, Frontmatter-Schlüssel). Für das Ersetzen beim Tippen und den lesenden CLI-Befehl. Rein, ohne `obsidian`-Import; liest keine Tabelle.
import { detectIban, detectPensionId, detectTaxId, type Detector } from "../../../kit/pii-detect";
import { restoreZones } from "./restore-zones";

export interface IdentifierSpot { start: number; end: number; value: string }

/** Ein `-` oder `_` zwischen zwei Zeichen einer Nummer („DE89-3704-…“, „65_929_…“): gelesen wie ein Leerzeichen, gleiche Länge, die Stellen bleiben. */
const JOINT = /([A-Za-z0-9])[-_](?=[A-Za-z0-9])/g;
const GLUED_BEFORE = /[A-Za-z0-9][-_]$/;
const GLUED_AFTER = /^(?:[-_]?[A-Za-z0-9])/;

/** Der Erkenner des Kits, zusätzlich auf dem Text mit gelesenen Verbindern. Ein dort neu gefundener Wert zählt nur, wenn er nicht Teil eines längeren Worts ist (`a_6592…`, `…00x`); die Prüfziffer prüft der Erkenner. */
function alsoJoined(detect: Detector): Detector {
  return (text) => {
    const plain = detect(text);
    const view = text.replace(JOINT, "$1 ");
    if (view === text) return plain;
    const more = detect(view).filter((f) => !plain.some((p) => p.start < f.end && f.start < p.end)
      && !GLUED_BEFORE.test(text.slice(Math.max(0, f.start - 2), f.start)) && !GLUED_AFTER.test(text.slice(f.end, f.end + 2)));
    return [...plain, ...more.map((f) => ({ ...f, text: text.slice(f.start, f.end) }))].sort((a, b) => a.start - b.start);
  };
}

/** Die Kennnummer-Erkenner der Engine und dieser Suche. */
export const ID_DETECTORS = { iban: alsoJoined(detectIban), taxId: alsoJoined(detectTaxId), pensionId: alsoJoined(detectPensionId) } as const;

/** Ein noch offener Backtick in der Zeile davor: der Nutzer schreibt vermutlich gerade ein Code-Stück, Markdown kennt es aber noch nicht. */
function inOpenCode(text: string, start: number): boolean {
  const line = text.slice(text.lastIndexOf("\n", start - 1) + 1, start);
  return (line.split("`").length - 1) % 2 === 1;
}

/** Aufsteigend und ohne Überlappung. */
export function identifierSpots(text: string): IdentifierSpot[] {
  const found: IdentifierSpot[] = [];
  for (const zone of restoreZones(text).spans) {
    const segment = text.slice(zone.start, zone.end);
    for (const detect of Object.values(ID_DETECTORS)) {
      for (const f of detect(segment)) found.push({ start: zone.start + f.start, end: zone.start + f.end, value: f.text });
    }
  }
  found.sort((a, b) => a.start - b.start || b.end - a.end);
  const out: IdentifierSpot[] = [];
  for (const s of found) if (s.start >= (out[out.length - 1]?.end ?? 0) && !inOpenCode(text, s.start)) out.push(s);
  return out;
}
