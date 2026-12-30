// vendored from obsidian-kit@0.173.0, src/pure/on-disk.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Steht der ersetzte Klartext wirklich nicht mehr auf der Platte? Obsidian sichert den Editor selbst, und beim Notizwechsel oder mit einer zweiten Ansicht kann der alte Stand zurückkommen. Wer „ersetzt“
// meldet, fragt vorher hier (bis 0.170 in der App `pseudonymizer`). Im Zweifel heißt die Antwort nein: Die Person verlässt sich darauf, dass der Klartext weg ist.
import { diffWords } from "./word-diff";
import type { WritePorts } from "./block-writer";
import { swapConfirmed } from "./edit-confirmed";
import { defaultSleep, NoteBusyError, plainNoteText, readNoteText, sameNoteText } from "./note-edit";

/** Was ein Schreiben geändert hat, Stück für Stück und nie über ein Zeilenende: `gone` musste weg, `put` kam dazu. */
export interface Replaced { gone: string[]; put: string[] }

const count = (text: string, part: string): number => text.split(part).length - 1;
/** Zeilen ohne Leerraum am Rand; nur Satzzeichen sind weder Klartext noch ein Beleg. */
const lines = (piece: string): string[] => piece.split("\n").map((l) => l.trim()).filter((l) => /[\p{L}\p{N}]/u.test(l));

/** Der Unterschied zweier Fassungen; `null`: zu verschieden für einen genauen Vergleich. Zeile für Zeile, solange keine dazukommt oder wegfällt: über eine lange Notiz am Stück gibt der Wort-Diff auf. */
export function replacedIn(before: string, next: string): Replaced | null {
  const [a, b] = [plainNoteText(before).split("\n"), plainNoteText(next).split("\n")];
  const pairs = a.length === b.length ? a.map((line, i): [string, string] => [line, b[i] ?? ""]) : [[a.join("\n"), b.join("\n")] as const];
  const out: Replaced = { gone: [], put: [] };
  for (const [x, y] of pairs) {
    if (x === y) continue;
    const { changes, exact } = diffWords(x, y, { mergeGapTokens: 0 });
    if (!exact) return null;
    for (const c of changes) {
      out.gone.push(...lines(x.slice(c.oldStart, c.oldEnd)));
      out.put.push(...lines(y.slice(c.newStart, c.newEnd)));
    }
  }
  return out;
}

/** Trägt `disk` die Fassung `next`, auch wenn inzwischen an anderer Stelle weitergeschrieben wurde? Was weg sein muss, steht dort nicht öfter als in `next`, und was dazukam, nicht seltener. */
export function carries(disk: string, next: string, replaced: Replaced | null): boolean {
  const [now, want] = [plainNoteText(disk), plainNoteText(next)];
  if (now === want) return true;
  return replaced !== null && replaced.gone.every((x) => count(now, x) <= count(want, x)) && replaced.put.every((x) => count(now, x) >= count(want, x));
}

/** Ist etwas von dem, was weg sein muss, wieder da? Ein fehlender Platzhalter allein heißt das nicht, den darf jemand gelöscht haben. Steht dann aber noch eine Hälfte eines Stücks da, kam das alte zurück, und
 *  jemand hat hineingetippt (`Max Musxtermann`): Was an einer Stelle dazukommt, lässt eine Hälfte ganz. Wer über die Mitte hinweg löscht oder ersetzt, trifft beide, das sieht diese Prüfung nicht. */
export function returned(disk: string, next: string, replaced: Replaced): boolean {
  if (!carries(disk, next, { ...replaced, put: [] })) return true;
  if (carries(disk, next, replaced)) return false;
  const [now, want] = [plainNoteText(disk), plainNoteText(next)];
  const halves = replaced.gone.flatMap((x) => [x.slice(0, Math.ceil(x.length / 2)), x.slice(Math.ceil(x.length / 2))]);
  return halves.some((x) => /[\p{L}\p{N}]/u.test(x) && count(now, x) > count(want, x));
}

const POLL_MS = 100;
/** So oft liest `readSaved` neu, wenn zugleich getippt wird. */
const ROUNDS = 5;

/** Wo die Notiz liegt; als Funktion auch dann, wenn jemand sie inzwischen umbenennt. */
export type Place = string | (() => string);
const pathOf = (place: Place): string => (typeof place === "string" ? place : place());

/** Liest die Notiz, bis `holds` gilt; `false` nach der Frist, oder wenn sie nicht zu lesen ist. */
export async function onDisk(ports: WritePorts, place: Place, holds: (disk: string) => boolean, waitMs: number): Promise<boolean> {
  // Nicht lesbar kann heißen: kurz gesperrt oder gerade umbenannt. Es zählt der letzte Versuch.
  for (let waited = 0; ; waited += POLL_MS) {
    if (await ports.vault.read(pathOf(place)).then(holds, () => false)) return true;
    if (waited >= waitMs) return false;
    await defaultSleep(POLL_MS);
  }
}

/** Der Text der Notiz, und die Platte trägt ihn auch. Wer daraus schließt, dass nichts mehr zu ersetzen oder anzuhängen ist, liest hiermit: Ist das Sichern eines früheren Versuchs gescheitert (Platte voll),
 *  steht der Platzhalter nur im offenen Editor und der Klartext noch in der Datei. Dann wird jetzt gesichert; gelingt es nicht, wirft es `NoteBusyError`. */
export async function readSaved(ports: WritePorts, path: string): Promise<string> {
  const busy = (): NoteBusyError => new NoteBusyError(path, ports.busyText?.(path));
  for (let i = 0; i < ROUNDS; i++) {
    const text = await readNoteText(ports, path);
    if (ports.editorFor(path) === null) return text;
    const r = await swapConfirmed(ports, path, text, text);
    if (r.kind === "error") throw r.error;
    // `stale`: Inzwischen wurde getippt, dann gilt der neue Text.
    if (r.kind === "stale") continue;
    if (r.kind === "same" && !r.persisted) throw busy();
    return text;
  }
  throw busy();
}

/** Ist der Klartext aus `before` wieder da, nachdem die Platte schon `next` trug? Im Zweifel nein: Es ging ja schon einmal gut, und die Person arbeitet weiter. */
export async function isBack(ports: WritePorts, path: string, before: string, next: string): Promise<boolean> {
  const disk = await ports.vault.read(path).catch(() => next);
  const replaced = replacedIn(before, next);
  return replaced === null ? sameNoteText(disk, before) : returned(disk, next, replaced);
}

/** Nach einem Schreiben über `editAtomic` oder `swapNote`: Steht die Änderung von `before` nach `next` auf der Platte? Gewartet hat der Schreibweg schon, hier genügt ein kurzes Nachsehen. */
export function changeOnDisk(ports: WritePorts, place: Place, before: string, next: string): Promise<boolean> {
  const replaced = replacedIn(before, next);
  return onDisk(ports, place, (disk) => carries(disk, next, replaced), 1000);
}
