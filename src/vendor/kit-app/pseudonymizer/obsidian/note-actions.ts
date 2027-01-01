// vendored from obsidian-kit@0.178.0, src/apps/pseudonymizer/obsidian/note-actions.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { Notice } from "obsidian";
import type { PlaceholderTable } from "../../../kit/placeholder-table";
import { listPersons, type PersonOption } from "../core/forget-plan";
import type { MemoryTable } from "../core/memory-table";
import { locateFrontmatter } from "../../../kit/frontmatter";
import { frontmatterCovered, rewriteNote, splitNote, type NoteSplit } from "../../../kit/note-parts";
import { UNCHECKED_MESSAGE } from "../core/patterns";
import { emphasisOf, wordAfter, wordBefore } from "../../../kit/emphasis";
import { applyPlan, decisionsOf, planSelection, tableValueStands, type Answer, type Applied, type CandidateKind } from "../core/transform";
import { t } from "../../../kit/i18n";
import { defaultSleep, editAtomic, NoteAlteredError, NoteBusyError, NoteFieldError, NoteFieldRevertError, NoteNotUtf8Error, readNoteText, swapNote, type EditFailure } from "../../../kit/note-edit";
import type { WritePorts } from "../../../kit/block-writer";
import { noteName } from "../../../kit/rel-path";
import { changeOnDisk, isBack, readSaved } from "../../../kit/on-disk";
import { findPlaceholders, placeholderIdFromBytes } from "../../../kit/placeholder";
import { checkPart, locateHeldPlaces, type HeldCheck } from "../../../kit/held-places";
import { PSEUDONYMIZER_PLUGIN_ID, type PseudonymizerApi, type TransformPart } from "../../../kit/pseudonymizer-source";
import type { PersistResult, TableChange } from "./table-store";

/** Die Befehle „Auswahl pseudonymisieren“ und „Diese Notiz pseudonymisieren“ (Bauplan Aufgabe 15; Spec 8.9, 11.1, 11.2). Importiert `obsidian` nur für `Notice`; Fenster und Editor kommen als Stellvertreter herein,
 *  damit der Ablauf ohne Obsidian prüfbar ist (`tests/note-actions.test.ts`).
 *
 *  Auswahl: erst die Tabelle (`persist`), DANN die Notiz (`editAtomic`). Scheitert `persist`, bleibt die Notiz unverändert. Steht die Auswahl nicht mehr an ihrer Stelle (die Notiz hat sich während der Fragen geändert),
 *  wird nichts geschrieben und eine Notice sagt es. GRENZE: Der Tabelleneintrag ist dann schon geschrieben und bleibt; er ist harmlos (ein Eintrag ohne Fundstelle in einer Notiz), und ein zweiter Lauf findet ihn wieder.
 *
 *  Notiz: ein `transform` mit Prüffenster über den Text und alle Text-Eigenschaften, EIN neuer Gesamttext, EIN `swapNote` (nur wenn die Notiz inzwischen unverändert ist; kein Teilerfolg). Keine Schnappschüsse
 *  (Spec 11.1: ein Vorher-Schnappschuss läge im Klartext im Plugin-Ordner); die Umkehr ist Obsidians Rückgängig und der Dateiverlauf, und die Bestätigung sagt das. Eine Notiz mit `mail_id` gehört mailstone und
 *  wird nicht angefasst. GRENZE wie oben: scheitert das Schreiben der Notiz nach dem `transform`, bleiben dessen neue Einträge in der Tabelle.
 *  Eigenschaften, deren gelesener Wert nicht belegt der ganze Wert ist (verschachtelt, Fortsetzungszeile, Kommentar, Blockskalar; Beleg: Gleichheit mit `parseYaml` auf dem Block des gelesenen Texts), werden ausgelassen und mit Namen gemeldet (B1).
 *  Was `splitNote` gar nicht führt (Schlüssel in Anführungszeichen, tiefere Ebenen, Kommentare), meldet `frontmatterCovered` als Lücke ohne Namen, wie in den Läufen.
 *  Danach liest dieselbe Prüfung wie in den Läufen das Ergebnis (`heldCheck`), ohne die schon mit Namen gemeldeten Eigenschaften: bleibt ein bekannter Name oder offener Fund stehen (`alt_Max …`, Kommentar, Link), nennt eine
 *  Notice die Art der Stelle. Sie hält nichts auf.
 *  „Ersetzt“ heißt: Die Notiz auf der Platte trägt den Klartext nicht mehr (`changeOnDisk`). Lädt oder sichert Obsidian die Notiz noch, scheitert das Schreiben oder bleibt es unklar, gilt „nicht ersetzt“, und die
 *  Meldung nennt die Notiz (die Person kann längst in einer anderen sein).
 *  Kein Klartext in einer Notice oder `console`: Meldungen nennen höchstens Platzhalter, Zahlen und den Namen der Notiz. */

/** Die Auswahl im Editor, wie der Befehl sie festhält, bevor er etwas fragt: Pfad, Spanne (Zeichen im Text des Editors) und der gewählte Text. */
export interface SelectionInfo { path: string; from: number; to: number; text: string }

/** Wer die gewählte Person ist: ein neuer Eintrag (bei einem Namen eine neue Person oder Organisation nach der Art, sonst „gehört niemandem“) oder ein vorhandener. */
export type OwnerPick = { kind: "new" } | { kind: "entry"; id: string };

/** Die Stellen, an denen die Befehle die Oberfläche berühren. Der Klartext steht nur in diesen Fenstern, solange sie offen sind. */
export interface NoteUi {
  chooseKind(): Promise<CandidateKind | null>;
  chooseOwner(kind: CandidateKind, options: readonly PersonOption[]): Promise<OwnerPick | null>;
  notify(key: string, ...args: (string | number)[]): void;
}

/** Was die Befehle vom Plugin brauchen. */
export interface NoteHost {
  memory: MemoryTable;
  /** Die Plugin-API: der Befehl für die Notiz geht über `transform`, nicht an ihr vorbei. */
  api: Pick<PseudonymizerApi, "transform">;
  /** Schreibt die Vereinigung aus dem frischen Stand und `change` in die eigene Gerätedatei (Warteschlange des Bausteins der Gerätedateien). */
  persist(change: TableChange): Promise<PersistResult>;
  /** Die Prüfung der Läufe auf stehen gebliebene Namen, für die Notiz an diesem Pfad; sie schreibt nichts. */
  heldCheck(path: string): (part: TransformPart) => Promise<HeldCheck>;
  ports(): WritePorts;
  /** Die Auswahl im aktiven Editor; `null` ohne Editor. */
  selection(): SelectionInfo | null;
  /** Die aktive Markdown-Notiz; `null` ohne. */
  activeNote(): { path: string; name: string } | null;
  /** Obsidians `parseYaml` auf den Frontmatter-Block des Texts, der gelesen und gepatcht wird (nicht der `metadataCache`, der nachläuft, N3). Belegt, welche Eigenschaften der Kit-Leser ganz liest (B1). Darf werfen. */
  parseYaml(yaml: string): unknown;
  ui: NoteUi;
  changed(): void;
  /** Zufallsbytes für neue Kennungen; Vorgabe `crypto.getRandomValues`. Nur für Tests austauschbar. */
  random?: (length: number) => Uint8Array;
}

const NAME_KINDS: ReadonlySet<CandidateKind> = new Set<CandidateKind>(["person", "organisation"]);

/** Warum der Klartext noch in der Notiz stehen kann. */
type Open = EditFailure | "field" | "utf8" | "altered" | "unconfirmed" | "back" | "error";
const OPEN_KEY: Record<Open, string> = {
  busy: "notice.open.busy", field: "notice.open.field", utf8: "notice.open.utf8", altered: "notice.open.altered", "write-failed": "notice.open.failed", "not-found": "notice.open.failed", unconfirmed: "notice.open.unconfirmed", back: "notice.open.back", error: "notice.open.error",
};
const sayOpen = (h: NoteHost, name: string, why: Open): void => { h.ui.notify(OPEN_KEY[why], name); };
/** Steht die Schreibmarke im Feld oder ist die Datei nicht in UTF-8, hilft Warten nicht: Das sind eigene Sätze. Hat ein anderes Plugin mitgeschrieben oder kann ein Feld der Seitenleiste den alten Wert zurückbringen, ist die Notiz geändert, und „nicht ersetzt“ wäre falsch. */
const whyOpen = (r: { reason: EditFailure; error: unknown }): Open =>
  r.error instanceof NoteFieldError ? "field" : r.error instanceof NoteFieldRevertError ? "unconfirmed" : r.error instanceof NoteNotUtf8Error ? "utf8" : r.error instanceof NoteAlteredError && r.error.changed ? "altered" : r.reason;
/** Der gemeinsame Schreibweg lehnt eine Datei ab, die nicht in UTF-8 gespeichert ist. Vorab gefragt, damit niemand erst entscheidet und neue Einträge in die Tabelle kommen. */
const notUtf8 = async (ports: WritePorts, path: string, text: string): Promise<boolean> => text.includes("\uFFFD") && (await ports.isUtf8?.(path)) === false;
/** Der Text einer Ausnahme könnte Klartext tragen: er bleibt weg. */
const sayThrown = (h: NoteHost, name: string | null, error: unknown): void => {
  if (name === null) h.ui.notify("notice.failed");
  else sayOpen(h, name, error instanceof NoteBusyError ? "busy" : "error");
};

/** Obsidian sichert eine zweite Ansicht derselben Notiz bis zu 2 s später und kann damit den alten Text zurückbringen. */
const LATE_MS = 3000;
/** Sieht nach der Erfolgsmeldung noch einmal nach und sagt es, wenn der Klartext wieder dasteht. */
async function lookAgain(h: NoteHost, name: string, path: string, before: string, next: string): Promise<void> {
  await defaultSleep(LATE_MS);
  if (await isBack(h.ports(), path, before, next)) sayOpen(h, name, "back");
}

type Spot = { from: number; to: number; value: string };
type SpotCheck = "ok" | "moved" | "boundary" | "mail";

/** Eine Notiz mit `mail_id` im Frontmatter gehört mailstone und wird nicht angefasst. */
export const isMailNote = (split: NoteSplit): boolean => split.hasFrontmatter && "mail_id" in split.data;

/** Steht der Wert noch an seiner Stelle, und grenzt er außen an kein Wortzeichen? (Ein Platzhalter, der an Buchstaben klebt, würde vom Rückweg nicht gefunden.) */
function checkSpot(text: string, spot: Spot): SpotCheck {
  // Eine Notiz mit `mail_id` gehört mailstone (Spec 8.9): die Nachrichtenzone wäre sonst ein Konflikt für mailstone (K4b).
  if (isMailNote(splitNote(text, null))) return "mail";
  if (text.slice(spot.from, spot.to) !== spot.value) return "moved";
  const emphasis = emphasisOf("text", text);
  return wordBefore(text, spot.from, emphasis) || wordAfter(text, spot.to, emphasis) ? "boundary" : "ok";
}

function saySpot(h: NoteHost, name: string, c: Exclude<SpotCheck, "ok">): void {
  if (c === "moved") h.ui.notify("notice.selection.moved", name);
  else h.ui.notify(c === "mail" ? "notice.note.mailstone" : "notice.selection.boundary");
}

/** Die Auswahl ohne Leerraum an den Rändern, mit der Spanne des Rests. */
function trimmed(sel: SelectionInfo): Spot {
  const lead = sel.text.length - sel.text.trimStart().length;
  const value = sel.text.trim();
  return { from: sel.from + lead, to: sel.from + lead + value.length, value };
}

function sayWhyNoTable(h: NoteHost): void {
  h.ui.notify(h.memory.state() === "locked" ? "notice.locked" : "notice.notSetUp");
}

function answerOf(kind: CandidateKind, pick: OwnerPick): Answer {
  if (NAME_KINDS.has(kind)) return pick.kind === "entry" ? { action: "replace", entry: pick.id } : { action: "replace", carrier: kind === "organisation" ? "organisation" : "person" };
  return { action: "replace", owner: pick.kind === "entry" ? { entry: pick.id } : "nobody" };
}

/** Die Einträge, die für diese Art zur Wahl stehen: ein Name kann nur zu einer Person oder Organisation gehören (ein Eintrag ohne Namensträger hat keinen Namen), ein Wert zu jedem Eintrag. */
function ownersFor(kind: CandidateKind, options: readonly PersonOption[]): PersonOption[] {
  return NAME_KINDS.has(kind) ? options.filter((o) => o.kind !== "none") : [...options];
}

function persistFailed(h: NoteHost, error: "locked" | "not-ready" | "storage-failed", storageKey: string): void {
  h.ui.notify(error === "locked" ? "notice.locked" : error === "not-ready" ? "notice.notSetUp" : storageKey);
}

/** Setzt den Platzhalter über `applyPlan` ein (Plan mit genau dieser Stelle, ohne Kandidaten): Unterstriche daneben werden wie beim Planen umgestellt. */
function replaceSpot(text: string, spot: Spot, kind: CandidateKind, placeholder: string, table: PlaceholderTable, lang: "de" | "en"): string {
  const req = { caller: "selection", documentKey: "selection", interactive: false, acceptSpaced: true, parts: [{ id: "note", kind: "text" as const, value: text }] };
  const edit = { partId: "note", start: spot.from, end: spot.to, value: spot.value, field: null, kind, placeholder, candidate: null };
  const done = applyPlan(req, { replacements: new Map(), candidates: [], edits: [edit], entities: [] }, table, new Map(), () => "", lang);
  return (done.ok ? done.parts[0]?.value : undefined) ?? text;
}

/** Befehl „Auswahl pseudonymisieren“ (Spec 8.9): fragt Art und Person, schreibt die Tabelle, dann die Notiz. */
export async function pseudonymizeSelection(h: NoteHost): Promise<void> {
  let name: string | null = null;
  try {
    const table = h.memory.table();
    if (table === null) { sayWhyNoTable(h); return; }
    const sel = h.selection();
    const spot = sel === null ? null : trimmed(sel);
    if (sel === null || spot === null || spot.value === "") { h.ui.notify("notice.selection.empty"); return; }
    if (findPlaceholders(spot.value).length > 0) { h.ui.notify("notice.selection.placeholder"); return; }
    name = noteName(sel.path);
    const ports = h.ports();
    // Vorab auf demselben Stand prüfen, auf dem `editAtomic` später entscheidet: kein Fragen für eine Auswahl, die nicht ersetzbar ist.
    const shown = await readNoteText(ports, sel.path);
    if (await notUtf8(ports, sel.path, shown)) { sayOpen(h, name, "utf8"); return; }
    const pre = checkSpot(shown, spot);
    if (pre !== "ok") { saySpot(h, name, pre); return; }

    const kind = await h.ui.chooseKind();
    if (kind === null) return;
    const pick = await h.ui.chooseOwner(kind, ownersFor(kind, listPersons(table, h.memory.language())));
    if (pick === null) return;

    // 1. Die Tabelle. Läuft in der Warteschlange auf dem frischen Stand: hat ein anderer Weg den Wert inzwischen angelegt, gilt dessen Platzhalter.
    const lang = h.memory.language();
    const random = h.random ?? ((n: number) => crypto.getRandomValues(new Uint8Array(n)));
    const newId = (): string => placeholderIdFromBytes(random(7)) ?? "";
    const { req, plan, key } = planSelection(spot.value, kind);
    const answers = new Map<string, Answer>([[key, answerOf(kind, pick)]]);
    let outcome: Applied | null = null;
    const res = await h.persist((current) => {
      outcome = applyPlan(req, plan, current, answers, newId, lang);
      return outcome.ok ? outcome.table : current;
    });
    if (res !== undefined) { persistFailed(h, res.error, "notice.selection.storage"); return; }
    const applied = outcome as Applied | null;
    const placeholder = applied !== null && applied.ok ? applied.parts[0]?.value : undefined;
    if (placeholder === undefined || placeholder === "") { h.ui.notify("notice.selection.storage"); return; }
    h.changed();

    // 2. Erst danach die Notiz, nur an der Stelle, an der die Auswahl noch steht.
    const r = await editAtomic(ports, sel.path, (before) => {
      const check = checkSpot(before, spot);
      const next = check === "ok" ? replaceSpot(before, spot, kind, placeholder, table, lang) : null;
      return { outcome: { check, before, next: next ?? before }, next };
    });
    if (r.kind === "error") { sayOpen(h, name, whyOpen(r)); return; }
    const { check, before, next } = r.outcome;
    if (check !== "ok") saySpot(h, name, check);
    else if (!r.changed) sayOpen(h, name, "write-failed");
    else if (await changeOnDisk(ports, sel.path, before, next)) {
      h.ui.notify("notice.selection.done", placeholder);
      void lookAgain(h, name, sel.path, before, next).catch(() => undefined);
    } else sayOpen(h, name, "unconfirmed");
  } catch (error) {
    sayThrown(h, name, error);
  }
}

/** Der Text ohne die Zeilen der Eigenschaften, die schon mit Namen gemeldet sind. Eine Kommentarzeile am Rand gehört zu keiner. */
function withoutNamed(text: string, skipped: readonly string[]): string {
  const block = skipped.length === 0 ? null : locateFrontmatter(text);
  if (block === null) return text;
  let named = false;
  const rest = block.raw.split("\n").filter((line) => {
    if (line.startsWith("#")) return true;
    // Fortgesetzt wird eine Eigenschaft nur von eingerückten Zeilen, Leerzeilen und Listenpunkten; jede andere Zeile am Rand beginnt eine neue, auch mit `-` am Anfang des Namens.
    if (line.trim() !== "" && !/^(?:\s|-(?:\s|$))/.test(line)) named = skipped.includes((/^[^:]*(?=:)/.exec(line)?.[0] ?? "").trim());
    return !named;
  });
  return `---\n${rest.join("\n")}\n---\n${text.slice(block.bodyFrom)}`;
}

/** Befehl „Diese Notiz pseudonymisieren“ (Spec 8.9): Prüffenster über Text und Text-Eigenschaften, ein neuer Gesamttext, ein `swapNote`. */
export async function pseudonymizeNote(h: NoteHost): Promise<void> {
  let name: string | null = null;
  try {
    if (h.memory.table() === null) { sayWhyNoTable(h); return; }
    const note = h.activeNote();
    if (note === null) { h.ui.notify("notice.copy.noNote"); return; }
    name = note.name;
    const ports = h.ports();
    // Der Stand, gegen den getauscht wird, kommt aus derselben Quelle, über die geschrieben wird (offener Editor zuerst).
    const before = await readSaved(ports, note.path);
    if (await notUtf8(ports, note.path, before)) { sayOpen(h, name, "utf8"); return; }
    const reader = (yaml: string): unknown => h.parseYaml(yaml);
    const split = splitNote(before, reader);
    /** Steht noch eine Nummer der Tabelle da, die kein Erkenner liest? Dann nennt sie die Gegenprüfung. */
    const valueStays = (text: string): boolean => {
      const table = h.memory.table();
      return table !== null && tableValueStands(text, table, decisionsOf(table), note.path);
    };
    const held = h.heldCheck(note.path);
    const check = async (part: TransformPart): Promise<HeldCheck> => (valueStays(part.value) ? "found" : held(part));
    /** „Nichts gefunden“ sagt eine Meldung nur, wenn die Gegenprüfung in `text` nichts sieht: sonst nennt sie allein, was stehen bleibt. */
    const nothingFound = async (text: string): Promise<boolean> => (await check(checkPart("check", withoutNamed(text, split.skipped)))) === "clean";
    /** Alles, was in `text` ungeprüft oder stehen blieb: ausgelassene Eigenschaften mit Namen, dann Lücken und Fundstellen im Rest. */
    const sayRest = async (text: string): Promise<void> => {
      if (split.skipped.length > 0) h.ui.notify("notice.note.skipped", split.skipped.join(", "));
      if (!frontmatterCovered({ ...split, work: withoutNamed(split.work, split.skipped) }, reader)) h.ui.notify("notice.note.partial");
      const rest = withoutNamed(text, split.skipped);
      if ((await check(checkPart("check", rest))) === "clean") return;
      const places = await locateHeldPlaces(rest, check);
      h.ui.notify("notice.note.remaining", places.map((p) => t(`modal.preview.place.${p}`)).join(", "));
    };
    if (isMailNote(split)) { h.ui.notify("notice.note.mailstone"); return; }
    /** Was an einem Wort klebt und stehen bleibt, weil ein Leerzeichen dort etwas zerbräche: die Art der Stelle, nie der Wert. */
    const stuckNote = (places: readonly string[]): void => { h.ui.notify("notice.note.stuck", places.map((p) => t(`modal.preview.place.${p}`)).join(", ")); };
    if (split.parts.length === 0) { if (await nothingFound(split.work)) h.ui.notify("notice.note.empty", name); await sayRest(split.work); return; }

    const result = await h.api.transform({ caller: PSEUDONYMIZER_PLUGIN_ID, documentKey: note.path, interactive: true, title: note.name, parts: split.parts, acceptStuck: true, acceptSpaced: true });
    h.changed();
    if ("error" in result) {
      switch (result.error) {
        case "not-ready": h.ui.notify("notice.notSetUp"); break;
        case "locked": h.ui.notify("notice.locked"); break;
        case "cancelled": h.ui.notify("notice.note.cancelled"); break;
        case "deferred": h.ui.notify(result.message === UNCHECKED_MESSAGE ? "notice.note.unchecked" : "notice.note.deferred"); break;
        case "storage-failed": h.ui.notify("notice.note.storage"); break;
        default: sayOpen(h, name, "error");
      }
      return;
    }
    const next = rewriteNote(split, result.parts);
    if (!next.ok) { h.ui.notify("notice.note.properties"); return; }
    if (next.text === split.work) {
      if (result.stuck !== undefined) stuckNote(result.stuck);
      else if (await nothingFound(split.work)) h.ui.notify("notice.note.none", name);
      await sayRest(split.work);
      return;
    }
    const swapped = await swapNote(ports, note.path, before, next.text);
    if (swapped.kind === "stale") { h.ui.notify("notice.note.stale", name); return; }
    if (swapped.kind === "error") { sayOpen(h, name, whyOpen(swapped)); return; }
    if (!(await changeOnDisk(ports, note.path, before, next.text))) { sayOpen(h, name, "unconfirmed"); return; }
    if (swapped.kind === "swapped") h.ui.notify("notice.note.done", result.applied);
    else if (await nothingFound(next.text)) h.ui.notify("notice.note.none", name);
    if (result.spaced !== undefined) h.ui.notify("batch.result.spaced", placeholderNames(result.spaced.map((s) => s.placeholder)));
    if (result.stuck !== undefined) stuckNote(result.stuck);
    void lookAgain(h, name, note.path, before, next.text).catch(() => undefined);
    await sayRest(next.text);
  } catch (error) {
    sayThrown(h, name, error);
  }
}

/** Platzhalter für eine Meldung oder Zeile: jeder einmal, höchstens drei, dann die Zahl der übrigen. */
export function placeholderNames(list: readonly string[]): string {
  const names = [...new Set(list)];
  return names.slice(0, 3).join(", ") + (names.length > 3 ? ` ${t("modal.preview.more", names.length - 3)}` : "");
}

/** Meldungen als Notice (Vorgabe für `NoteUi.notify`). Dass Klartext stehen geblieben sein kann, steht länger da: Die Person ist oft schon in einer anderen Notiz. */
export function noticeNotify(key: string, ...args: (string | number)[]): void {
  new Notice(t(key, ...args), ...(key.startsWith("notice.open.") ? [10_000] : []));
}
