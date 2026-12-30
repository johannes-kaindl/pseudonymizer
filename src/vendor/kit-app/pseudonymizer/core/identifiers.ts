// vendored from obsidian-kit@0.172.0, src/apps/pseudonymizer/core/identifiers.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Kennnummern in einem Notiztext finden: IBAN, Steuer-ID, Rentenversicherungsnummer mit gültiger Prüfziffer, nur in Bereichen, in denen `transform` ersetzen würde (`replaceableNoteSpans`: nicht in Code, Kommentar,
// Link-Ziel, URL, Wikilink, Frontmatter-Schlüssel). Für das Ersetzen beim Tippen und den lesenden CLI-Befehl. Rein, ohne `obsidian`-Import; liest keine Tabelle.
import { detectIban, detectPensionId, detectTaxId } from "../../../kit/pii-detect";
import { replaceableNoteSpans } from "../../../kit/note-spans";

export interface IdentifierSpot { start: number; end: number; value: string }

/** Die Kennnummer-Erkenner der Engine und dieser Suche. */
export const ID_DETECTORS = { iban: detectIban, taxId: detectTaxId, pensionId: detectPensionId } as const;

/** Ein noch offener Backtick in der Zeile davor: der Nutzer schreibt vermutlich gerade ein Code-Stück, Markdown kennt es aber noch nicht. */
function inOpenCode(text: string, start: number): boolean {
  const line = text.slice(text.lastIndexOf("\n", start - 1) + 1, start);
  return (line.split("`").length - 1) % 2 === 1;
}

/** Aufsteigend und ohne Überlappung. */
export function identifierSpots(text: string): IdentifierSpot[] {
  const found: IdentifierSpot[] = [];
  for (const zone of replaceableNoteSpans(text, { allow: ["mailto-target"] })) {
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
