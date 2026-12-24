// vendored from obsidian-kit@0.164.4, src/apps/pseudonymizer/obsidian/typing-ids.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// „Kennnummern ohne Rückfrage ersetzen“ beim Tippen: nach einer kurzen Pause ersetzt das Plugin fertig getippte Kennnummern in der Notiz, die gerade bearbeitet wird, über den Editor (EINE `transaction`:
// die Schreibmarke läuft mit, ein Rückgängig stellt alle Nummern wieder her). Nichts wird geschrieben, wenn die Einstellung aus ist, die Tabelle gesperrt oder nicht eingerichtet ist, ein Lauf läuft, die Notiz
// mailstone gehört oder in einem ausgeschlossenen Ordner liegt. Klartext steht nur im Arbeitsspeicher; keine Meldung, keine Konsole.
import type { Editor } from "obsidian";
import type { Engine } from "../core/engine";
import { identifierSpots, type IdentifierSpot } from "../core/identifiers";
import { splitNote } from "../../../kit/note-parts";
import { PSEUDONYMIZER_PLUGIN_ID } from "../../../kit/pseudonymizer-source";
import { findPlaceholders } from "../../../kit/placeholder";
import { isMailNote } from "./note-actions";

/** So lange nach der letzten Änderung wartet das Ersetzen. */
export const TYPING_PAUSE_MS = 1500;

export interface TypingIdsHost {
  enabled(): boolean;
  /** Die Tabelle ist offen und kein Lauf läuft. */
  ready(): boolean;
  /** Ordner der Tabelle, Konfigurationsordner, „Auslassen“, Nicht-Markdown. */
  excluded(path: string): boolean;
  engine: Pick<Engine, "transform">;
  parseYaml(yaml: string): unknown;
  changed(): void;
}

/** Was vom `info` des Ereignisses gebraucht wird: die Datei, die die Ansicht JETZT zeigt. */
export interface TypingTarget { readonly file: { path: string } | null }

export interface TypingIds {
  onChange(editor: Editor, info: TypingTarget): void;
  stop(): void;
}

/** Ein Ersatz dieses Plugins und wie oft Platzhalter und Wert nach der letzten Änderung in der Notiz standen. */
interface Done { value: string; placeholder: string; placeholders: number; values: number }
interface NoteMemory { done: Done[]; keep: Set<string> }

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

export function createTypingIds(host: TypingIdsHost): TypingIds {
  const notes = new Map<string, NoteMemory>();
  /** Je Notiz ein Warten; eine Änderung in einer anderen Notiz verwirft es nicht. */
  const pending = new Map<string, { timer: number; editor: Editor }>();
  const infos = new WeakMap<Editor, TypingTarget>();
  const cancel = (path: string): void => { const had = pending.get(path); if (had !== undefined) window.clearTimeout(had.timer); pending.delete(path); };
  const stop = (): void => { for (const path of [...pending.keys()]) cancel(path); };

  function schedule(path: string, editor: Editor): void {
    cancel(path);
    // Die Ausnahme könnte Klartext tragen: sie bleibt weg, die Notiz bleibt, wie sie ist.
    pending.set(path, { editor, timer: window.setTimeout(() => {
      pending.delete(path);
      const info = infos.get(editor);
      if (info !== undefined) void replace(editor, info, path).catch(() => undefined);
    }, TYPING_PAUSE_MS) });
  }

  /** Steht noch eine Nummer nur wegen der Schreibmarke an? Ein Bewegen der Marke meldet Obsidian nicht: später noch einmal nachsehen. */
  function rearm(editor: Editor, path: string, text: string): void {
    if (pending.has(path)) return;
    const keep = notes.get(path)?.keep;
    const selections = selectionsOf(editor);
    if (identifierSpots(text).some((s) => keep?.has(s.value) !== true && stillTyped(text, s, selections))) schedule(path, editor);
  }

  /** Jetzt nicht (`composing`): später erneut nachsehen. Ein inzwischen neu gestelltes Warten bleibt. */
  function defer(editor: Editor, path: string): void {
    if (!pending.has(path)) schedule(path, editor);
  }

  const memoryOf = (path: string): NoteMemory => {
    let had = notes.get(path);
    if (had === undefined) { had = { done: [], keep: new Set() }; notes.set(path, had); }
    return had;
  };

  /** Rückgängig erkennen: in EINER Änderung verschwindet ein Platzhalter dieses Plugins und sein Wert kommt wieder. Dann bleibt der Wert, bis er aus der Notiz verschwunden ist. */
  function follow(path: string, text: string): void {
    const memory = notes.get(path);
    if (memory === undefined) return;
    for (const value of memory.keep) if (!text.includes(value)) memory.keep.delete(value);
    for (const d of memory.done) {
      const placeholders = count(text, d.placeholder);
      const values = count(text, d.value);
      if (placeholders < d.placeholders && values > d.values) memory.keep.add(d.value);
      d.placeholders = placeholders;
      d.values = values;
    }
  }

  const due = (path: string, editor: Editor, text: string): IdentifierSpot[] => {
    const selections = selectionsOf(editor);
    const keep = notes.get(path)?.keep;
    return identifierSpots(text).filter((s) => keep?.has(s.value) !== true && !stillTyped(text, s, selections));
  };

  async function replace(editor: Editor, info: TypingTarget, path: string): Promise<void> {
    const open = (): boolean => host.enabled() && host.ready() && info.file?.path === path;
    if (!open()) return;
    if (composing(editor)) { defer(editor, path); return; }
    const text = editor.getValue();
    rearm(editor, path, text);
    const spots = due(path, editor, text);
    if (spots.length === 0) return;
    const split = splitNote(text, (yaml) => host.parseYaml(yaml));
    if (isMailNote(split)) return;
    const base = { caller: PSEUDONYMIZER_PLUGIN_ID, documentKey: path, interactive: false };
    // Zuerst die ganze Notiz, nur Kennnummern: so bekommt eine neue Nummer den Besitzer, den die Struktur (Signaturblock) belegt. Das Ergebnis selbst wird nicht übernommen.
    if (split.parts.length > 0 && "error" in (await host.engine.transform({ ...base, parts: split.parts }, { idsOnly: true }))) return;
    const placeholders = new Map<string, string>();
    for (const { value } of spots) {
      if (placeholders.has(value)) continue;
      const res = await host.engine.transform({ ...base, parts: [{ id: "value", value, kind: "line" }] }, { idsOnly: true });
      if ("error" in res) return;
      const out = res.parts[0]?.value ?? "";
      const [found] = findPlaceholders(out);
      // Nur ein Ergebnis, das ganz ein Platzhalter ist („hier lassen“ und Ausnahmen kommen unverändert zurück).
      if (found !== undefined && found.start === 0 && found.end === out.length) placeholders.set(value, out);
    }
    host.changed();
    // Inzwischen kann weitergetippt worden sein: alles wird auf dem Stand von JETZT bestimmt und ohne Unterbrechung geschrieben.
    if (!open()) return;
    if (composing(editor)) { defer(editor, path); return; }
    const now = editor.getValue();
    rearm(editor, path, now);
    const changes = due(path, editor, now).flatMap((s) => {
      const placeholder = placeholders.get(s.value);
      return placeholder === undefined ? [] : [{ spot: s, placeholder }];
    });
    if (changes.length === 0) return;
    editor.transaction({ changes: changes.map((c) => ({ from: editor.offsetToPos(c.spot.start), to: editor.offsetToPos(c.spot.end), text: c.placeholder })) });
    const after = editor.getValue();
    const memory = memoryOf(path);
    for (const { spot, placeholder } of changes) {
      memory.done = memory.done.filter((d) => d.value !== spot.value);
      memory.done.push({ value: spot.value, placeholder, placeholders: count(after, placeholder), values: count(after, spot.value) });
    }
  }

  return {
    onChange(editor, info) {
      const path = info.file?.path;
      if (path === undefined || host.excluded(path)) return;
      follow(path, editor.getValue());
      infos.set(editor, info);
      const had = pending.get(path);
      cancel(path);
      if (!host.enabled()) return;
      // Dieselbe Notiz in zwei Bereichen meldet beide Editoren: der mit dem Fokus zählt.
      schedule(path, had !== undefined && had.editor !== editor && had.editor.hasFocus() && !editor.hasFocus() ? had.editor : editor);
    },
    stop,
  };
}
