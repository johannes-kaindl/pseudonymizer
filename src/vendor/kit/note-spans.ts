// vendored from obsidian-kit@0.172.0, src/pure/note-spans.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Die Bereiche einer Notiz, in denen Text ersetzt werden darf: im Text wie `listReplaceableSpans` (code-kit), im Frontmatter-Block je Eigenschaftswert für sich. Rein.
//
// Der Block ist nie als Ganzes frei: Ein Wert, der eine Adresse (`cover: https://…`), ein Wikilink (`up: "[[…]]"`) oder ein Code-Stück ist, bleibt geschützt; Schlüssel, Aufzählungszeichen, Fortsetzungs- und
// Kommentarzeilen gehören zu keinem Bereich, ebenso wenig eine Zeile, die `frontmatterValues` nicht ganz versteht.
import { frontmatterValues } from "./note-parts";
import { listReplaceableSpans, type ReplaceableOptions, type TextRange } from "./replaceable-spans";

/** Aufsteigend und ohne Überlappung, Offsets im ganzen Text.
 *  @example replaceableNoteSpans("---\na: x\n---\ny") // [{ start: 7, end: 8 }, { start: 12, end: 14 }] */
export const replaceableNoteSpans = (text: string, opts: ReplaceableOptions = {}): TextRange[] =>
  [...listReplaceableSpans(text, opts), ...frontmatterValues(text).flatMap(({ from, value }) => listReplaceableSpans(value, opts).map((r) => ({ start: from + r.start, end: from + r.end })))]
    .sort((x, y) => x.start - y.start);
