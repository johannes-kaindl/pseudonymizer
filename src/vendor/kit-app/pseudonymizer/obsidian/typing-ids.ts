// vendored from obsidian-kit@0.178.0, src/apps/pseudonymizer/obsidian/typing-ids.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// „Kennnummern ohne Rückfrage ersetzen“ beim Tippen: nach einer kurzen Pause ersetzt das Plugin fertig getippte Kennnummern in der Notiz, die gerade bearbeitet wird, über den Editor (EINE `transaction`:
// die Schreibmarke läuft mit, ein Rückgängig stellt alle Nummern wieder her). Nichts wird geschrieben, wenn die Einstellung aus ist, die Tabelle gesperrt oder nicht eingerichtet ist, ein Lauf läuft, die Notiz
// mailstone gehört oder in einem ausgeschlossenen Ordner liegt. Klartext steht nur im Arbeitsspeicher; keine Meldung, keine Konsole.
//
// Keine Nummer bleibt still stehen: Ist die Person inzwischen in einer anderen Notiz (oder im Lesemodus), ersetzt das Plugin über den gemeinsamen Schreibweg (`editAtomic`). Das ist einfacher als eine Meldung,
// die sie zurückschickt, und die Stelle ist eindeutig: dieselbe gültige Kennnummer im Text von jetzt. Als ersetzt gilt eine Nummer erst, wenn die Platte es zeigt; bis dahin sieht das Plugin noch
// `LOOKS`-mal nach und meldet dann den Namen der Notiz (`stays`).
import type { Editor } from "obsidian";
import type { Engine } from "../core/engine";
import { identifierSpots, type IdentifierSpot } from "../core/identifiers";
import { solidIn } from "../core/transform";
import { apart } from "../../../kit/placeholder-gap";
import { carries, onDisk } from "../../../kit/on-disk";
import { noSpaceValueSpans } from "../../../kit/note-parts";
import type { WritePorts } from "../../../kit/block-writer";
import { KEEP_LISTS } from "../../../kit/editor-write";
import { editAtomic, NoteBusyError, NoteFieldError, readNoteText } from "../../../kit/note-edit";
import { splitNote } from "../../../kit/note-parts";
import { PSEUDONYMIZER_PLUGIN_ID } from "../../../kit/pseudonymizer-source";
import { findPlaceholders, type Edit } from "../../../kit/placeholder";
import { isMailNote } from "./note-actions";

/** So lange nach der letzten Änderung wartet das Ersetzen. */
export const TYPING_PAUSE_MS = 1500;
/** So oft versucht es das Plugin ohne Erfolg, bevor es sich meldet. */
const LOOKS = 3;
/** Eine eingebettete Notiz (Canvas) sichert Obsidian selbst, rund 2 s nach der Änderung. */
const SAVED_WITHIN_MS = 3000;
/** Wie oft auf eine ruhige Ansicht gewartet wird (wie `readNoteText`). */
const QUIET_ROUNDS = 5;

export interface TypingIdsHost {
  enabled(): boolean;
  /** Die Tabelle ist offen. */
  ready(): boolean;
  /** Ein Lauf über Ordner oder ein Import läuft: Das Ersetzen wartet, bis er fertig ist. */
  busy(): boolean;
  ports(): WritePorts;
  /** Ordner der Tabelle, Konfigurationsordner, „Auslassen“, Nicht-Markdown. */
  excluded(path: string): boolean;
  engine: Pick<Engine, "transform">;
  parseYaml(yaml: string): unknown;
  changed(): void;
  /** Gibt es die Notiz noch? */
  exists(path: string): boolean;
  /** In dieser Notiz ließ sich eine Kennnummer nicht ersetzen: die Meldung nennt ihren Namen, nie die Nummer. */
  stays(path: string): void;
}

/** Was vom `info` des Ereignisses gebraucht wird: die Datei, die die Ansicht JETZT zeigt, und ihr Modus (im Lesemodus verpufft ein Schreiben in den Editor). */
export interface TypingTarget { readonly file: { path: string } | null; getMode?(): string }

export interface TypingIds {
  onChange(editor: Editor, info: TypingTarget): void;
  stop(): void;
}

/** Ein Ersatz dieses Plugins; `saved`: Die Platte hat ihn gezeigt. */
interface Done { value: string; placeholder: string; saved: boolean }
/** `told`: Nummern, die an einem Wort kleben, wo ein Leerzeichen etwas zerbräche; je Nummer eine Meldung. `last`: der letzte Ersatz über den Editor und der Text davor. */
interface NoteMemory { done: Done[]; keep: Set<string>; told: Set<string>; text: string; failed: number; last: { editor: Editor; before: string; values: string[] } | null }

const count = (text: string, part: string): number => text.split(part).length - 1;

/** Wird die Nummer noch getippt? Die Schreibmarke oder Auswahl berührt sie, oder zwischen ihr und der Marke steht nur Zwischenraum (die nächste Gruppe kann noch kommen). */
function stillTyped(text: string, spot: IdentifierSpot, selections: readonly { from: number; to: number }[]): boolean {
  return selections.some((s) => (s.from <= spot.end && s.to >= spot.start) || (s.from > spot.end && /^[ \t]*$/.test(text.slice(spot.end, s.from))));
}

/** Hat der Editor eine Eingabe offen (IME, tote Taste)? Ein Schreiben ließe dann den Rohtext stehen (`ni日本`, `caf´é`). */
function composing(editor: Editor): boolean {
  // In einer Tabellenzelle tippt der Nutzer in einem eigenen Editor (`activeCM`), der Haupteditor meldet dann nichts.
  const { cm, activeCM } = editor as Editor & Partial<Record<"cm" | "activeCM", { composing?: boolean; compositionStarted?: boolean }>>;
  return [cm, activeCM].some((view) => view?.composing === true || view?.compositionStarted === true);
}

function selectionsOf(editor: Editor): { from: number; to: number }[] {
  return editor.listSelections().map((s) => {
    const a = editor.posToOffset(s.anchor);
    const b = editor.posToOffset(s.head ?? s.anchor);
    return { from: Math.min(a, b), to: Math.max(a, b) };
  });
}

/** Steht die Schreibmarke in einer Tabellenzelle? Obsidian öffnet dafür einen eigenen Editor (`activeCM`), die Stelle meldet weiter der Haupteditor (gemessen in 1.16.2). */
function inCell(editor: Editor): boolean {
  const { cm, activeCM } = editor as Editor & { cm?: unknown; activeCM?: unknown };
  return activeCM !== undefined && activeCM !== null && activeCM !== cm;
}

/** Wo gerade getippt wird: Ohne Fokus tippt dort niemand mehr, dann hält die Schreibmarke keine Nummer zurück. In einer Tabellenzelle zählt die ganze Zeile der Tabelle: Ein Ersatz darin baut die Zelle neu auf,
 *  und was die Person weitertippt, käme nirgends an (10 von 10 Mal, Welle 50). Die Nummer ist dran, sobald die Zelle verlassen ist (`rearm`). */
function marksOf(editor: Editor): { from: number; to: number }[] {
  if (!editor.hasFocus()) return [];
  if (!inCell(editor)) return selectionsOf(editor);
  return editor.listSelections().map(({ anchor, head }) => {
    const [first, last] = [Math.min(anchor.line, head.line), Math.max(anchor.line, head.line)];
    return { from: editor.posToOffset({ line: first, ch: 0 }), to: editor.posToOffset({ line: last, ch: editor.getLine(last).length }) };
  });
}

export function createTypingIds(host: TypingIdsHost): TypingIds {
  // Kein `debouncedByKey` (code-kit): `onChange` wählt den Editor nach dem WARTENDEN Eintrag (Fokus), und dessen Argumente gibt der Baustein nicht her.
  // Beim Entladen fällt das Wartende weg (`stop`): die Notiz behält, was getippt wurde, und nach dem Entladen schreibt nichts mehr.
  // Geschlüsselt nach der Datei, nicht nach dem Pfad: die Datei bleibt beim Umbenennen dieselbe, ihr Pfad wechselt.
  const notes = new WeakMap<object, NoteMemory>();
  /** Je Notiz ein Warten; eine Änderung in einer anderen Notiz verwirft es nicht. */
  const pending = new Map<{ path: string }, { timer: number; editor: Editor }>();
  const infos = new WeakMap<Editor, TypingTarget>();
  const cancel = (file: { path: string }): void => { const had = pending.get(file); if (had !== undefined) window.clearTimeout(had.timer); pending.delete(file); };
  let stopped = false;
  const stop = (): void => { stopped = true; for (const file of [...pending.keys()]) cancel(file); };
  const off = (file: { path: string }): boolean => stopped || !host.enabled() || !host.ready() || host.excluded(file.path);

  function schedule(file: { path: string }, editor: Editor): void {
    cancel(file);
    // Die Ausnahme könnte Klartext tragen: sie bleibt weg, die Notiz bleibt, wie sie ist.
    pending.set(file, { editor, timer: window.setTimeout(() => {
      pending.delete(file);
      const info = infos.get(editor);
      if (info !== undefined) void replace(editor, info, file).catch(() => { missed(editor, file); });
    }, TYPING_PAUSE_MS) });
  }

  /** Steht noch eine Nummer nur wegen der Schreibmarke an? Ein Bewegen der Marke meldet Obsidian nicht: später noch einmal nachsehen. */
  function rearm(editor: Editor, file: { path: string }, text: string): void {
    if (pending.has(file)) return;
    const keep = notes.get(file)?.keep;
    const selections = marksOf(editor);
    if (identifierSpots(text).some((s) => keep?.has(s.value) !== true && stillTyped(text, s, selections))) schedule(file, editor);
  }

  /** Jetzt nicht (`composing`, ein Lauf): später erneut nachsehen. Ein inzwischen neu gestelltes Warten bleibt. */
  function defer(editor: Editor, file: { path: string }): void {
    if (!pending.has(file)) schedule(file, editor);
  }

  const memoryOf = (file: { path: string }): NoteMemory => {
    let had = notes.get(file);
    if (had === undefined) { had = { done: [], keep: new Set(), told: new Set(), text: "", failed: 0, last: null }; notes.set(file, had); }
    return had;
  };

  /** Eine Nummer steht vielleicht noch da: noch einmal nachsehen, nach `LOOKS` Versuchen einmal melden. Danach versucht es die nächste Änderung an der Notiz wieder, gemeldet wird erst nach einem Erfolg neu. */
  function missed(editor: Editor, file: { path: string }): void {
    if (off(file)) return;
    const memory = memoryOf(file);
    memory.failed++;
    if (memory.failed < LOOKS) defer(editor, file);
    else if (memory.failed === LOOKS) host.stays(file.path);
  }

  /** Rückgängig erkennen: in der gerade geänderten Stelle verschwindet ein Platzhalter dieses Plugins und sein Wert kommt wieder. Dann bleibt der Wert, bis er aus der Notiz verschwunden ist.
   *  Stand der Ersatz noch nicht auf der Platte, kann er auch beim Notizwechsel verloren gegangen sein, dann muss die Nummer noch einmal dran. Zurückgenommen ist er in diesem Fall nur, wenn eine Eingabe in
   *  denselben Editor (`by`) genau den Text von davor bringt: Beim Laden meldet Obsidian keine Eingabe, und die nächste bringt ein Zeichen mehr.
   *  Gezählt wird nur das Fenster um die Änderung (gemeinsamer Anfang und Schluss abgezogen), nicht der ganze Text je Ersatz. */
  function follow(file: { path: string }, text: string, by?: Editor): void {
    const memory = notes.get(file);
    if (memory === undefined) return;
    if (by !== undefined && memory.last?.editor === by && memory.last.before === text) { for (const value of memory.last.values) memory.keep.add(value); memory.last = null; }
    // Der Ersatz ist weg, der Wert wieder da, und der Text ist trotzdem nicht der von davor: Er ging beim Laden verloren, und jemand tippt weiter. Löscht die Person das Zeichen wieder, ist das kein Rückgängig.
    else if (by !== undefined && memory.last !== null && memory.last.values.some((v) => text.includes(v) && !memory.done.some((d) => d.value === v && text.includes(d.placeholder)))) memory.last = null;
    for (const values of [memory.keep, memory.told]) for (const value of values) if (!text.includes(value)) values.delete(value);
    const old = memory.text;
    memory.text = text;
    if (old === text) return;
    const max = Math.min(old.length, text.length);
    let head = 0; while (head < max && old.charCodeAt(head) === text.charCodeAt(head)) head++;
    let tail = 0; while (tail < max - head && old.charCodeAt(old.length - 1 - tail) === text.charCodeAt(text.length - 1 - tail)) tail++;
    const pad = Math.max(0, ...memory.done.map((d) => Math.max(d.value.length, d.placeholder.length)));
    const from = Math.max(0, head - pad), cut = Math.max(0, tail - pad);
    const was = old.slice(from, old.length - cut), is = text.slice(from, text.length - cut);
    for (const d of memory.done) if (d.saved && count(is, d.placeholder) < count(was, d.placeholder) && count(is, d.value) > count(was, d.value)) memory.keep.add(d.value);
  }

  /** Die Nummern, die jetzt zu ersetzen sind. `editor`: Dort steht die Notiz gerade, dann wartet die Nummer an der Schreibmarke. */
  const due = (file: { path: string }, editor: Editor | null, text: string): IdentifierSpot[] => {
    const selections = editor === null ? [] : marksOf(editor);
    const keep = notes.get(file)?.keep;
    return identifierSpots(text).filter((s) => keep?.has(s.value) !== true && !stillTyped(text, s, selections));
  };

  /** Steht alles, was dieses Plugin zuletzt ersetzt hat, auch auf der Platte? */
  async function confirm(editor: Editor, file: { path: string }): Promise<void> {
    const memory = notes.get(file);
    if (memory === undefined) return;
    const { text } = memory;
    const fresh = memory.done.filter((d) => !d.saved);
    const replaced = { gone: fresh.map((d) => d.value), put: fresh.map((d) => d.placeholder) };
    if (fresh.length > 0 && !(await onDisk(host.ports(), () => file.path, (disk) => carries(disk, text, replaced), SAVED_WITHIN_MS))) { missed(editor, file); return; }
    for (const d of fresh) d.saved = true;
    memory.failed = 0;
  }

  async function replace(editor: Editor, info: TypingTarget, file: { path: string }): Promise<void> {
    if (off(file)) return;
    if (host.busy()) { defer(editor, file); return; }
    const ports = host.ports();
    const here = (): boolean => info.file === file && info.getMode?.() !== "preview";
    /** Das Warten, solange Obsidian die Notiz lädt oder sichert; `null`: Jetzt darf ohne `await` gelesen und geschrieben werden. */
    const waiting = (): Promise<boolean> | null => ports.settled?.(file.path) ?? null;
    let text: string;
    try {
      text = await readNoteText(ports, file.path);
    } catch (error) {
      // Kurz gesperrt (Virenscanner, Cloud-Ordner) oder gerade umbenannt: noch einmal. Nur eine Notiz, die es nicht mehr gibt, braucht nichts mehr.
      if (error instanceof NoteBusyError || host.exists(file.path)) missed(editor, file);
      return;
    }
    if (here()) {
      // Eben zurückgekommen: Solange die Notiz lädt, ist der Editor leer, und das hieße „nichts zu ersetzen“.
      if (composing(editor) || waiting() !== null) { defer(editor, file); return; }
      text = editor.getValue();
      follow(file, text);
      rearm(editor, file, text);
    } else follow(file, text);
    const spots = due(file, here() ? editor : null, text);
    if (spots.length === 0) { await confirm(editor, file); return; }
    const split = splitNote(text, (yaml) => host.parseYaml(yaml));
    if (isMailNote(split)) return;
    const base = { caller: PSEUDONYMIZER_PLUGIN_ID, documentKey: file.path, interactive: false, acceptStuck: true, acceptSpaced: true };
    // Zuerst die ganze Notiz, nur Kennnummern: so bekommt eine neue Nummer den Besitzer, den die Struktur (Signaturblock) belegt. Das Ergebnis selbst wird nicht übernommen.
    if (split.parts.length > 0 && "error" in (await host.engine.transform({ ...base, parts: split.parts }, { idsOnly: true }))) { missed(editor, file); return; }
    const placeholders = new Map<string, string>();
    for (const { value } of spots) {
      if (placeholders.has(value)) continue;
      const res = await host.engine.transform({ ...base, parts: [{ id: "value", value, kind: "line" }] }, { idsOnly: true });
      if ("error" in res) { missed(editor, file); return; }
      const out = res.parts[0]?.value ?? "";
      const [found] = findPlaceholders(out);
      // Nur ein Ergebnis, das ganz ein Platzhalter ist („hier lassen“ und Ausnahmen kommen unverändert zurück).
      if (found !== undefined && found.start === 0 && found.end === out.length) placeholders.set(value, out);
    }
    host.changed();

    // Inzwischen kann weitergetippt oder die Notiz gewechselt worden sein: alles wird auf dem Stand von JETZT bestimmt und ohne Unterbrechung geschrieben, und nur, wenn Obsidian die Notiz nicht gerade lädt oder sichert.
    for (let i = 0, busy = waiting(); busy !== null; i++, busy = waiting()) if (i === QUIET_ROUNDS || !(await busy)) { missed(editor, file); return; }
    if (off(file)) return;
    if (host.busy()) { defer(editor, file); return; }
    type Change = Edit & { value: string };
    const applied = (now: string, list: readonly Change[]): string => list.reduceRight((t, e) => t.slice(0, e.start) + e.insert + t.slice(e.end), now);
    const stuck = new Set<string>();
    const changesIn = (now: string, at: Editor | null): Change[] => {
      const wanted = due(file, at, now).flatMap(({ start, end, value }): Change[] => {
        const insert = placeholders.get(value);
        return insert === undefined ? [] : [{ start, end, insert, value }];
      });
      const placed = apart(now, wanted, " ", solidIn(now, noSpaceValueSpans(now)));
      stuck.clear();
      for (const s of placed.stuck) stuck.add(s.edit.value);
      return placed.edits;
    };
    let changes: Change[] = [];
    let after = "";
    let last: NoteMemory["last"] = null;
    let taken = false;
    if (here()) {
      if (composing(editor)) { defer(editor, file); return; }
      const now = editor.getValue();
      follow(file, now);
      rearm(editor, file, now);
      changes = changesIn(now, editor);
      // Steht die Schreibmarke im Feld einer Eigenschaft, die sich ändert, brächte Obsidian beim Verlassen den alten Wert zurück: erst verlassen, dann mit dem Text von danach noch einmal.
      if (changes.length > 0 && ports.leaveField?.(file.path, now, applied(now, changes)) === true) { defer(editor, file); return; }
      // Steht sie in der Seitenleiste in diesem Feld, hilft nur warten: Sobald die Person es verlässt, wird ersetzt.
      if (changes.length > 0 && (ports.heldField?.(file.path, now, applied(now, changes)) ?? null) !== null) { defer(editor, file); return; }
      if (changes.length > 0) editor.transaction({ changes: changes.map((e) => ({ from: editor.offsetToPos(e.start), to: editor.offsetToPos(e.end), text: e.insert })) }, KEEP_LISTS);
      after = editor.getValue();
      // Obsidian verwirft eine Änderung an den Eigenschaften ohne Meldung, wenn die Schreibmarke danach falsch stünde (`note-edit`, Z12): Dann steht der alte Text noch da, und der gemeinsame Schreibweg übernimmt.
      taken = changes.length === 0 || after !== now;
      if (taken && changes.length > 0) {
        last = { editor, before: now, values: changes.map((c) => c.value) };
        void ports.save?.(file.path, editor).catch(() => undefined);
      }
    }
    if (!taken) {
      const at = here() ? editor : null;
      const r = await editAtomic(ports, file.path, (now) => {
        const list = off(file) ? [] : changesIn(now, at);
        const next = applied(now, list);
        return { outcome: { list, next, now }, next: list.length === 0 ? null : next };
      }, { persistWaitMs: 0 });
      if (r.kind === "error") { if (r.error instanceof NoteFieldError) defer(editor, file); else missed(editor, file); return; }
      ({ list: changes, next: after } = r.outcome);
      if (at !== null && changes.length > 0) {
        // Auch so nicht angekommen: Nichts davon gilt als ersetzt, sonst hielte `follow` den alten Text für ein Rückgängig.
        if (editor.getValue() === r.outcome.now) { missed(editor, file); return; }
        last = { editor, before: r.outcome.now, values: changes.map((c) => c.value) };
      }
    }
    const memory = memoryOf(file);
    const untold = [...stuck].filter((value) => !memory.told.has(value));
    for (const value of untold) memory.told.add(value);
    if (untold.length > 0) host.stays(file.path);
    if (changes.length > 0) {
      memory.text = after;
      memory.last = last;
      const values = new Set(changes.map((c) => c.value));
      memory.done = [...memory.done.filter((d) => !values.has(d.value)), ...[...values].map((value) => ({ value, placeholder: placeholders.get(value) ?? "", saved: false }))];
    }
    await confirm(editor, file);
  }

  return {
    onChange(editor, info) {
      const file = info.file;
      if (!file || host.excluded(file.path)) return;
      if (notes.has(file)) follow(file, editor.getValue(), editor);
      infos.set(editor, info);
      const had = pending.get(file);
      cancel(file);
      if (!host.enabled()) return;
      // Dieselbe Notiz in zwei Bereichen meldet beide Editoren: der mit dem Fokus zählt.
      schedule(file, had !== undefined && had.editor !== editor && had.editor.hasFocus() && !editor.hasFocus() ? had.editor : editor);
    },
    stop,
  };
}
