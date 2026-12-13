// vendored from obsidian-kit@0.154.0, src/pure/placeholder-moves.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// „Hier lassen“-Entscheidungen der Platzhalter-Tabelle folgen dem Umbenennen (aus der App `pseudonymizer`, Lauf über viele Notizen). Rein: kein `obsidian`-Import.
import { tableIsPlain, tableSetPlain, type PlaceholderTable } from "./placeholder-table";
import { isPlaceholderId } from "./placeholder";

/** „Hier lassen“ hängt am Dokument-Schlüssel: nach dem Umbenennen gilt es auch unter dem neuen, sonst fände der nächste Lauf den Wert wieder offen. Liefert `table` selbst, wenn nichts zu tun ist. */
export function carryKeepHere(table: PlaceholderTable, moves: readonly (readonly [from: string, to: string])[], newId: () => string): PlaceholderTable {
  let next = table;
  for (const [from, to] of moves) {
    for (const note of table.decisions) {
      if (note.doc !== from || !tableIsPlain(table, from, note.text)) continue;
      const id = newId();
      const r = isPlaceholderId(id) ? tableSetPlain(next, to, note.text, true, { id }) : null;
      if (r?.ok === true) next = r.table;
    }
  }
  return next;
}
