// vendored from obsidian-kit@0.178.0, src/apps/pseudonymizer/core/identifiers.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Kennnummern in einem Notiztext finden: IBAN, Steuer-ID, Rentenversicherungsnummer mit gültiger Prüfziffer, nur in Bereichen, in denen `transform` ersetzen würde (`replaceableNoteSpans`: nicht in Code, Kommentar,
// Link-Ziel, URL, Wikilink, Frontmatter-Schlüssel). Für das Ersetzen beim Tippen und den lesenden CLI-Befehl. Rein, ohne `obsidian`-Import; liest keine Tabelle.
import { detectIban, detectPensionId, detectTaxId } from "../../../kit/pii-detect";
import type { TextRange } from "../../../kit/replaceable-spans";
import { replaceableNoteSpans } from "../../../kit/note-spans";
import { besideLoneUnderscore, emphasisOf, starredView } from "../../../kit/emphasis";

export interface IdentifierSpot { start: number; end: number; value: string }

/** Die Kennnummer-Erkenner der Engine und dieser Suche. */
export const ID_DETECTORS = { iban: detectIban, taxId: detectTaxId, pensionId: detectPensionId } as const;

/** Ein noch offener Backtick in der Zeile davor: der Nutzer schreibt vermutlich gerade ein Code-Stück, Markdown kennt es aber noch nicht. */
function inOpenCode(text: string, start: number): boolean {
  const line = text.slice(text.lastIndexOf("\n", start - 1) + 1, start);
  return (line.split("`").length - 1) % 2 === 1;
}

/** Aufsteigend und ohne Überlappung. Zusätzlich gelesen zwischen Unterstrich-Paaren wie bei den eigenen Mustern beim Planen (`starredView`: `_DE89…_`). Ein Fund nur dieser Lesung neben einem Unterstrich ohne Paar zählt nicht (`_foo_DE89…_`);
 *  was der Erkenner schon ohne sie findet, zählt weiter (`foo_DE89…`), auch wenn `transform` dort nichts ersetzt und den Text als nicht ganz geprüft meldet. */
export function identifierSpots(text: string): IdentifierSpot[] {
  const starred = starredView(text, emphasisOf("text", text));
  const read = (view: string, zone: TextRange): IdentifierSpot[] => Object.values(ID_DETECTORS).flatMap((detect) => detect(view.slice(zone.start, zone.end)))
    .map((f) => ({ start: zone.start + f.start, end: zone.start + f.end, value: text.slice(zone.start + f.start, zone.start + f.end) }));
  const found = replaceableNoteSpans(text, { allow: ["mailto-target"] }).flatMap((zone) => [...read(text, zone), ...(starred === text ? [] : read(starred, zone).filter((s) => !besideLoneUnderscore(starred, s)))]);
  found.sort((a, b) => a.start - b.start || b.end - a.end);
  const out: IdentifierSpot[] = [];
  for (const s of found) if (s.start >= (out[out.length - 1]?.end ?? 0) && !inOpenCode(text, s.start)) out.push(s);
  return out;
}
