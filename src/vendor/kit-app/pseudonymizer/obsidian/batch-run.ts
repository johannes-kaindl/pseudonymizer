// vendored from obsidian-kit@0.178.0, src/apps/pseudonymizer/obsidian/batch-run.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Ordner- und Vault-Lauf ohne Fenster (Spec pseudonymisierung-im-stapel §4 und §5): sammeln, entscheiden, Vorschau, schreiben mit versiegeltem Lauf-Schnappschuss. Kein `obsidian`-Laufzeit-Import:
// Dateien, Editor, Umbenennen und `parseYaml` kommen als Ports herein (`batch-ports.ts`), die Oberfläche ruft die vier Funktionen nacheinander.
//
// Vertrag der Ausgänge: Pfade sind Daten für die Oberfläche (Vorschau-Liste, Diff); sie gehen nie in eine Notice, ein Protokoll, die Konsole oder eine Fehlermeldung. Das Ergebnis des Schreibens trägt Zahlen, Gründe
// und die Pfade der Notizen, die nicht erledigt sind oder in denen etwas stehen bleibt (`open`, `remaining`), für das Fenster danach.
//
// Als geändert zählt eine Notiz erst, wenn die Platte den ersetzten Text zeigt (`pure/on-disk`), geprüft nach dem Schreiben und noch einmal am Ende des Laufs. Sonst steht sie unter `open` und behält ihren Namen.
//
// Schreiben in zwei Phasen: erst alle Inhalte, dann alle Umbenennungen. Obsidian zieht beim Umbenennen die Links in anderen Notizen nach; läge das zwischen zwei Inhalten, gälte die nächste Notiz als
// „geändert“. Ein Abbruch hält die erste Phase an; was schon geschrieben ist, bekommt noch seinen neuen Namen (eine Notiz ist ganz bearbeitet oder gar nicht).
import type { App } from "obsidian";
import { frontmatterCovered, noteTransformRequest, NOTE_NAME_PART_ID, rewriteNote, splitNote, type NoteSplit } from "../../../kit/note-parts";
import { carryKeepHere } from "../../../kit/placeholder-moves";
import { PSEUDONYMIZER_PLUGIN_ID, type StuckPlace, type TransformPart, type TransformRequest, type TransformResult } from "../../../kit/pseudonymizer-source";
import { NoteAlteredError, NoteBusyError, NoteFieldError, NoteFieldRevertError, plainNoteText, swapNote, swappedText, type EditFailure } from "../../../kit/note-edit";
import { isLinkRetargetByMoves, withMovedNames } from "../../../kit/link-retarget";
import { checkPart, locateHeldPlaces, type HeldCheck, type HeldPlace } from "../../../kit/held-places";
import type { WritePorts } from "../../../kit/block-writer";
import { nonUtf8Linkers } from "../../../kit-obsidian/non-utf8-linkers";
import { linkSourcesTo, type ResolvedLinks } from "../../../kit/link-sources";
import { previewPseudonymizeBatch, pseudonymizeBatch, type PseudonymizeBatchStopReason, type PseudonymizePort } from "../../../kit-obsidian/pseudonymizer-batch";
import { startRunSnapshot, type RunHandle, type RunSeal } from "../../../kit-obsidian/run-snapshot";
import { createCooperativeYield } from "../../../kit/cooperative-yield";
import { createMacrotaskPause, type MacrotaskPause } from "../../../kit/macrotask-pause";
import type { FileCandidate, FileFilter } from "../../../kit/file-filter";
import { firstFreeNameAsync } from "../../../kit/filename-policy";
import { placeholderIdFromBytes } from "../../../kit/placeholder";
import { baseName } from "../../../kit/rel-path";
import { sha256HexUtf8 } from "../../../kit/sha256";
import { addOpenValues, decisionsTable, type OpenValue } from "../core/batch-scan";
import type { PatternLoader } from "./pattern-file";
import { addNameVariants } from "../core/name-variants";
import { selectSources, type SkipReason, type SkippedFile, type SourceRules } from "../core/batch-source";
import type { MemoryTable } from "../core/memory-table";
import { changeOnDisk, readSaved, replacedIn, returned, type Replaced } from "../../../kit/on-disk";
import type { RuleGroup } from "../core/settings";
import type { ModelAsk, ModelDocument } from "../core/model-check";
import type { PatternHost } from "../core/patterns";
import { decisionsOf, marksLeftUncovered, openCandidates, planWithPatterns, withMarks, type Answer, type Mark } from "../core/transform";
import { isMailNote } from "./note-actions";
import type { PersistResult, TableChange } from "./table-store";
import { scopedPort } from "./engine";

export const RUN_ORIGIN = "pseudonymize-batch";

/** Was der Lauf von Vault, Editor und Obsidian braucht. */
export interface BatchPorts {
  /** ALLE Dateien des Vaults mit Tags und Eigenschaften (für den Filter). */
  files(): FileCandidate[];
  notes: WritePorts;
  /** Sind die Bytes der Datei UTF-8? Nur dann darf sie als Text geschrieben werden. */
  isText(path: string): Promise<boolean>;
  exists(path: string): Promise<boolean>;
  /** Der Pfad dieser Notiz, auch nachdem jemand sie umbenannt hat. */
  follow(path: string): () => string;
  /** Umbenennen mit Link-Nachzug (`fileManager.renameFile`). */
  rename(from: string, to: string): Promise<void>;
  parseYaml(yaml: string): unknown;
  /** Zieht Obsidian Links beim Umbenennen ohne Nachfrage nach (Einstellung `alwaysUpdateLinks`)? */
  linksFollowMoves(): boolean;
}

export interface BatchHost {
  /** Die Modell-Prüfung, wenn sie eingeschaltet ist (`core/model-check`). */
  model?: { ask: ModelAsk; patternHost?: PatternHost };
  /** Nur für den Lauf-Schnappschuss (Adapter unter dem Konfigurationsordner). */
  app: App;
  pluginId: string;
  memory: MemoryTable;
  /** Der Weg zu `api.transform` (`pseudonymizePort(app, "required")`). */
  port: PseudonymizePort;
  /** Die Wege, die von Menschen bestätigte Stellen kennen (Vorschau-Markierungen, Modell-Funde): Telefon, IBAN und Nummern schlägt die Engine nicht in der Tabelle nach. */
  marking(marks: readonly Mark[]): Pick<BatchHost, "port" | "checkPort">;
  /** Die bestätigten Stellen: bleibt von einer etwas stehen, gilt die Datei nicht als sauber. */
  marks?: readonly Mark[];
  persist(change: TableChange): Promise<PersistResult>;
  /** Nur im Lauf „Nur Kennnummern“: der lesende Weg mit normalem Umfang für die Restprüfung. Ohne ihn prüft `port`. */
  checkPort?: PseudonymizePort;
  /** Lauf „Nur Kennnummern“ (`idsOnlyHostOf`). */
  idsOnly?: true;
  /** Ließ der letzte Lauf „Nur Kennnummern“ über diesen Pfad einen offenen Fund stehen? */
  displaced?(path: string): boolean;
  rules(): Record<RuleGroup, boolean>;
  /** „Kennnummern ohne Rückfrage ersetzen“: die Gesamtprüfung zeigt sie dann nicht, die Engine ersetzt sie beim Schreiben (`openCandidates`). */
  autoIds?(): boolean;
  /** Die eigenen Muster (Muster-Datei). */
  patterns?: PatternLoader;
  sources(): SourceRules;
  seal: RunSeal;
  ports: BatchPorts;
  changed(): void;
  /** Zufallsbytes für neue Kennungen; Vorgabe `crypto.getRandomValues`. Nur für Tests austauschbar. */
  random?: (length: number) => Uint8Array;
  /** Die Atempause für die Oberfläche; Vorgabe eine Makrotask-Pause. */
  yieldToUi?: () => Promise<void>;
}

export interface RunControl { signal?: AbortSignal; onProgress?(done: number, total: number): void }

interface Doc { path: string; before: string; hash: string; split: NoteSplit; req: TransformRequest }

export const hashOf = (text: string): string => sha256HexUtf8(plainNoteText(text));
// Nicht `vaultDirname`: der Schrägstrich am Ende bleibt, die Aufrufer verketten direkt (in der Wurzel bleibt es "").
const folderOf = (path: string): string => path.slice(0, path.lastIndexOf("/") + 1);
export const newIdOf = (h: BatchHost) => (): string => placeholderIdFromBytes((h.random ?? ((n: number) => crypto.getRandomValues(new Uint8Array(n))))(7)) ?? "";

async function readDocument(h: BatchHost, path: string): Promise<Doc | { skip: SkipReason }> {
  try {
    if (!(await h.ports.isText(path))) return { skip: "not-text" };
    const before = await readSaved(h.ports.notes, path);
    const split = splitNote(before, (yaml) => h.ports.parseYaml(yaml));
    if (isMailNote(split)) return { skip: "mail" };
    return { path, before, hash: hashOf(before), split, req: { ...noteTransformRequest(PSEUDONYMIZER_PLUGIN_ID, path, split), acceptStuck: true, acceptSpaced: true } };
  } catch (error) {
    return { skip: error instanceof NoteBusyError ? "busy" : "unreadable" };
  }
}

/** Welche der Notizen gerade nicht zur Ruhe kommen. Scheitert die versiegelte Sicherung daran, nennt ihr Fehler bewusst keinen Pfad, der Bericht soll es aber. */
export async function stillBusy(h: BatchHost, paths: readonly string[]): Promise<string[]> {
  const calm = await Promise.all(paths.map(async (path) => (await h.ports.notes.settled?.(path)) ?? true));
  return paths.filter((_, i) => calm[i] === false);
}

/** Was ein Ergebnis von `transform` aus der Notiz macht: neuer Gesamttext (`null`: Inhalt unverändert) und neuer Dateiname (`null`: unverändert). `{ ok: false }`: eine Eigenschaft ist nicht sicher umzuschreiben. */
function rewrite(doc: Doc, parts: readonly Pick<TransformPart, "id" | "value">[]): { ok: true; text: string | null; name: string | null } | { ok: false } {
  const next = rewriteNote(doc.split, parts);
  if (!next.ok) return { ok: false };
  const name = parts.find((p) => p.id === NOTE_NAME_PART_ID)?.value;
  return { ok: true, text: next.text === doc.split.work ? null : next.text, name: name === undefined || name === baseName(doc.path) ? null : name };
}

/** Arbeitet die Liste nacheinander ab, gibt der Oberfläche Luft und meldet den Fortschritt; `false` bei Abbruch. */
export async function eachPath(h: BatchHost, paths: readonly string[], ctl: RunControl, work: (path: string) => Promise<void>): Promise<boolean> {
  let pause: MacrotaskPause | null = null;
  const pacer = createCooperativeYield({ yieldToUi: h.yieldToUi ?? ((): Promise<void> => (pause ??= createMacrotaskPause()).pause()), everyMs: 50 });
  try {
    for (const [i, path] of paths.entries()) {
      if (ctl.signal?.aborted === true) return false;
      await work(path);
      ctl.onProgress?.(i + 1, paths.length);
      await pacer.tick();
    }
    return ctl.signal?.aborted !== true;
  } finally {
    (pause as MacrotaskPause | null)?.close();
  }
}

/** Der freie Zielpfad einer Umbenennung, für Vorschau und Schreiben derselbe Weg. `taken`: schon vergebene Ziele des Laufs (klein); `freed`: Pfade, die der Lauf bis dahin verlassen hat
 *  (die Vorschau verschiebt nichts und muss das wissen, beim Schreiben sagt es `exists`). */
async function targetOf(h: BatchHost, path: string, name: string, taken: ReadonlySet<string>, freed: ReadonlySet<string> = new Set()): Promise<string> {
  const folder = folderOf(path);
  return folder + (await firstFreeNameAsync(name, "file", async (c) => taken.has((folder + c).toLowerCase()) || (!freed.has(folder + c) && h.ports.exists(folder + c))));
}

// ---- 1 und 2: Quelle und Sammeln -------------------------------------------------------------------------------------------------------------

export interface RunScan {
  /** Die lesbaren Notizen des Laufs. */
  paths: string[];
  /** Offene Werte, je Wert einer; leer: die Gesamtprüfung entfällt. */
  open: OpenValue[];
  skipped: SkippedFile[];
  uncovered: string[];
  /** Notizen mit Eigenschaften, die nicht an die Prüfung gehen (verschachtelt, Kommentar): dort kann Klartext stehen bleiben. */
  partial: string[];
}

export type CollectResult = { kind: "scanned"; scan: RunScan } | { kind: "no-table"; reason: "locked" | "not-set-up" } | { kind: "cancelled" };

/** Liest alle Notizen und sammelt die offenen Werte. Schreibt nichts, auch nichts in die Tabelle. */
export async function collectRun(h: BatchHost, filter: FileFilter, ctl: RunControl = {}): Promise<CollectResult> {
  const table = h.memory.table();
  if (table === null) return { kind: "no-table", reason: h.memory.state() === "locked" ? "locked" : "not-set-up" };
  const source = selectSources(h.ports.files(), filter, h.sources());
  const scan: RunScan = { paths: [], open: [], skipped: source.skipped, uncovered: source.uncovered, partial: [] };
  const open = new Map<string, OpenValue>();
  const patterns = (await h.patterns?.()) ?? null;
  const done = await eachPath(h, source.paths, ctl, async (path) => {
    const doc = await readDocument(h, path);
    if ("skip" in doc) { scan.skipped.push({ path, reason: doc.skip }); return; }
    const plan = await planWithPatterns(doc.req, table, decisionsOf(table), h.rules(), h.memory.language(), patterns);
    if (plan.incomplete) { scan.skipped.push({ path, reason: "unchecked" }); return; }
    scan.paths.push(path);
    if (!frontmatterCovered(doc.split, (yaml) => h.ports.parseYaml(yaml))) scan.partial.push(path);
    addOpenValues(open, path, doc.req.parts, openCandidates(plan.candidates, h.autoIds?.() ?? false));
    addNameVariants(open, path, doc.req.parts, plan, table, decisionsOf(table));
  });
  if (!done) return { kind: "cancelled" };
  scan.open = [...open.values()];
  return { kind: "scanned", scan };
}

// ---- 3: Entscheidungen -----------------------------------------------------------------------------------------------------------------------

export type DecideResult = { ok: true } | { ok: false; reason: "locked" | "not-ready" | "storage-failed" | "rejected" };

/** Alle Antworten (nach `candidateKey`, wie `answersOf` sie liefert) in EINEM `persist`. Ein Wert ohne Antwort bekommt die Vorgabe (ersetzen). */
export async function applyDecisions(h: BatchHost, open: readonly OpenValue[], answers: ReadonlyMap<string, Answer>): Promise<DecideResult> {
  if (open.length === 0) return { ok: true };
  let rejected = false;
  const res = await h.persist((current) => {
    const next = decisionsTable(current, open, answers, newIdOf(h), h.memory.language());
    rejected = next === null;
    return next ?? current;
  });
  if (res !== undefined) return { ok: false, reason: res.error };
  if (rejected) return { ok: false, reason: "rejected" };
  h.changed();
  return { ok: true };
}

// ---- Bestätigte Stellen ----------------------------------------------------------------------------------------------------------------------

/** Die Markierungen, die für dieses Dokument noch gelten: ohne die, die „hier“ oder „immer lassen“ heißen. */
export const marksFor = (marks: readonly Mark[], decisions: ReturnType<typeof decisionsOf>, docKey: string): Mark[] => marks.filter((m) => !decisions.isException(m.value) && !decisions.keepHere(docKey, m.value));

/** Der Host, dessen Wege die Stellen kennen. */
export const withConfirmed = (h: BatchHost, marks: readonly Mark[]): BatchHost => (marks.length === 0 ? h : { ...h, ...h.marking(marks), marks });

/** Bliebe von einem der Werte in `values` etwas stehen, wenn die Stellen aus `replaced` ersetzt werden? */
export async function leftUncovered(h: BatchHost, req: TransformRequest, values: readonly Mark[], replaced: readonly Mark[] = values): Promise<boolean> {
  const table = h.memory.table();
  if (table === null || values.length === 0) return false;
  const decisions = decisionsOf(table);
  const plan = await planWithPatterns(req, table, decisions, h.rules(), h.memory.language(), (await h.patterns?.()) ?? null);
  const own = (list: readonly Mark[]): Mark[] => marksFor(list, decisions, req.documentKey);
  return marksLeftUncovered(req, withMarks(req, plan, own(replaced)), own(values));
}

// ---- Modell-Prüfung --------------------------------------------------------------------------------------------------------------------------

/** Die Anfragen der lesbaren Notizen (für die Modell-Prüfung). */
export async function requestsOf(h: BatchHost, paths: readonly string[]): Promise<TransformRequest[]> {
  const out: TransformRequest[] = [];
  for (const path of paths) {
    const doc = await readDocument(h, path);
    if (!("skip" in doc)) out.push(doc.req);
  }
  return out;
}

/** Was an das Modell gehen darf: nur die von der Engine ersetzten Teile. Wartet etwas auf eine Entscheidung oder steht danach noch ein bekannter Name da, geht das Dokument nicht hinaus. */
export async function tokenisedDocuments(h: BatchHost, requests: readonly TransformRequest[]): Promise<{ docs: ModelDocument[]; withheld: number }> {
  const docs: ModelDocument[] = [];
  let withheld = 0;
  for (const req of requests) {
    const o = await h.port(req);
    if (o.kind !== "pseudonymized") { withheld++; continue; }
    const text = o.result.parts.map((p) => p.value).join("\n");
    if ((await heldCheck(h, req.documentKey)(checkPart("check", text))) !== "clean") { withheld++; continue; }
    const values = new Map(o.result.parts.map((p) => [p.id, p.value]));
    docs.push({ key: req.documentKey, parts: req.parts.map((p) => ({ ...p, value: values.get(p.id) ?? "" })) });
  }
  return { docs, withheld };
}

// ---- 4: Vorschau -----------------------------------------------------------------------------------------------------------------------------

export interface PreviewFile {
  path: string;
  /** Stand, den die Vorschau gelesen hat: nur über genau diesem Stand wird geschrieben. */
  hash: string;
  /** Ändert sich der Inhalt? */
  content: boolean;
  /** Neuer Dateiname oder `null`; ist er belegt, schon mit der Nummer, die er beim Schreiben bekommt. */
  newName: string | null;
  /** Zahl der ersetzten Stellen. */
  applied: number;
  /** Die Platzhalter, neben denen ein Leerzeichen (im Namen ein Bindestrich) dazukommt, je Stelle einer. */
  spaced?: readonly string[];
}

/** Die Platzhalter mit neuem Leerzeichen im Inhalt oder mit neuem Bindestrich im Dateinamen. */
export const spacedIn = (spaced: TransformResult["spaced"], where: "content" | "name"): string[] =>
  (spaced ?? []).filter((s) => (s.id === NOTE_NAME_PART_ID) === (where === "name")).map((s) => s.placeholder);

export interface RunPreview {
  /** „wird geändert“ (`content`) und „wird umbenannt“ (`newName`). */
  changes: PreviewFile[];
  unchanged: string[];
  /** Brauchen noch eine Entscheidung (seit dem Sammeln geändert). */
  waiting: string[];
  errors: string[];
  skipped: SkippedFile[];
  uncovered: string[];
  partial: string[];
  stopped?: PseudonymizeBatchStopReason;
  /** Umbenennungen sind geplant, aber Obsidian zöge die Links nicht ohne Nachfrage nach: so wird nichts geschrieben. */
  linksOff?: true;
  /** Notizen, in denen nach der Ersetzung ein bekannter Name oder offener Fund stehen bleibt. */
  remaining: Remaining[];
  /** Notizen (auch außerhalb der Quelle), an denen sich nur die Links auf umbenannte Notizen ändern. */
  linkOnly: string[];
  /** Werden nicht umbenannt, weil eine verlinkende Notiz kein UTF-8 ist (der Link-Nachzug zerstörte sie, `non-utf8-linkers`). */
  linkBlocked: string[];
  /** Lauf „Nur Kennnummern“: was stehen bleibt, sind offene Werte, nicht nur Namen. */
  idsOnly?: true;
}

/** Die Notizen, die nur der Link-Nachzug der geplanten Umbenennungen ändert (`metadataCache.resolvedLinks`, so aktuell wie Obsidians Cache). */
function linkOnlyOf(h: BatchHost, changes: readonly PreviewFile[], blocked: ReadonlySet<string> = new Set()): string[] {
  const moved = new Set(changes.filter((c) => c.newName !== null && !blocked.has(c.path)).map((c) => c.path));
  const planned = new Set(changes.map((c) => c.path));
  const resolved = (h.app.metadataCache as { resolvedLinks?: ResolvedLinks }).resolvedLinks;
  return [...linkSourcesTo(resolved, (target) => moved.has(target), { skip: (source) => planned.has(source) }).keys()].sort();
}

/** „Nur Kennnummern“: ersetzt wird nur mit diesem Umfang, die Prüfung auf Reste läuft mit dem normalen Umfang und liest nur. */
export function idsOnlyHostOf(base: BatchHost, engine: Parameters<typeof scopedPort>[0], failed: () => string): BatchHost {
  const rest = new Set<string>();
  const onDisplaced = (path: string, has: boolean): void => { if (has) rest.add(path); else rest.delete(path); };
  return { ...base, idsOnly: true, port: scopedPort(engine, { idsOnly: true, onDisplaced }, failed), checkPort: scopedPort(engine, { readOnly: true }, failed), displaced: (path) => rest.has(path) };
}

/** Eine Notiz, in der etwas stehen bleibt: Pfad und Art der Stelle, nie der Wert. */
export interface Remaining { path: string; places: (HeldPlace | StuckPlace)[] }

/** Die Stellen einer Notiz: Wo ein Leerzeichen etwas zerbräche (`stuck`), weiß die Engine genau; die Gegenprüfung nennt dafür nur `outside`. */
export const placesWith = (located: Remaining["places"], stuck: readonly StuckPlace[] = []): Remaining["places"] =>
  (stuck.length === 0 ? located : [...new Set([...located.filter((p) => p !== "outside"), ...stuck])]);

/** Die Prüfung eines fertigen Ergebnisses durch dieselbe Engine (Kit `held-places`). Der Dokument-Schlüssel ist der Pfad: „hier lassen“ zählt nicht als stehen geblieben. */
export const heldCheck = (h: Pick<BatchHost, "port" | "checkPort">, path: string) => async (part: TransformPart): Promise<HeldCheck> => {
  try {
    const o = await (h.checkPort ?? h.port)({ caller: PSEUDONYMIZER_PLUGIN_ID, documentKey: path, interactive: false, parts: [part] });
    if (o.kind === "wait") return "found";
    if (o.kind !== "pseudonymized") return "failed";
    return o.result.parts.find((p) => p.id === part.id)?.value === part.value ? "clean" : "found";
  } catch {
    return "failed";
  }
};

/** Was der Lauf täte: `previewPseudonymizeBatch` (unbeaufsichtigt), nichts wird geschrieben. Ein Abbruch steht als `stopped: "aborted"` da. */
export async function previewRun(h: BatchHost, scan: RunScan, ctl: RunControl = {}): Promise<RunPreview> {
  const preview: RunPreview = { changes: [], unchanged: [], waiting: [], errors: [], skipped: [...scan.skipped], uncovered: scan.uncovered, partial: scan.partial, remaining: [], linkOnly: [], linkBlocked: [], ...(h.idsOnly ? { idsOnly: true as const } : {}) };
  const displaced = new Set<string>();
  /** Beanstandete Ergebnisse; nach den Umbenennungen noch einmal geprüft, weil der Link-Nachzug Namen in Linkzielen ersetzt. */
  const flagged = new Map<string, string>();
  const stuck = new Map<string, readonly StuckPlace[]>();
  const spaced = new Map<string, TransformResult["spaced"]>();
  let current: Doc | null = null;
  async function* items(): AsyncGenerator<{ key: string; req: TransformRequest }> {
    for (const path of scan.paths) {
      const doc = await readDocument(h, path);
      if ("skip" in doc) { preview.skipped.push({ path, reason: doc.skip }); continue; }
      current = doc;
      yield { key: path, req: doc.req };
    }
  }
  const port: PseudonymizePort = async (req) => {
    const outcome = await h.port(req);
    const doc = current;
    if (outcome.kind !== "pseudonymized" || doc === null) return outcome;
    if (h.displaced?.(doc.path) || (h.marks !== undefined && (await leftUncovered(h, doc.req, h.marks)))) displaced.add(doc.path);
    const next = rewrite(doc, outcome.result.parts);
    if (!next.ok) preview.errors.push(doc.path);
    else if (next.text === null && next.name === null) preview.unchanged.push(doc.path);
    else preview.changes.push({ path: doc.path, hash: doc.hash, content: next.text !== null, newName: next.name, applied: outcome.result.applied });
    spaced.set(doc.path, outcome.result.spaced);
    if (outcome.result.stuck !== undefined) stuck.set(doc.path, outcome.result.stuck);
    if (next.ok) {
      const text = next.text ?? doc.split.work;
      if ((await heldCheck(h, doc.path)(checkPart("check", text))) !== "clean") flagged.set(doc.path, text);
    }
    return outcome;
  };
  const r = await previewPseudonymizeBatch(items(), {
    port, total: scan.paths.length, ...(ctl.signal ? { signal: ctl.signal } : {}), ...(h.yieldToUi ? { yieldToUi: h.yieldToUi } : {}),
    onProgress: (done, total) => ctl.onProgress?.(done, total ?? scan.paths.length),
  });
  preview.waiting.push(...r.waiting.map((w) => w.key));
  preview.errors.push(...r.errors.map((e) => e.key));
  if (r.stopped) preview.stopped = r.stopped.reason;
  for (const c of preview.changes) {
    if (c.newName === null || (await nonUtf8Linkers(h.app, c.path)).length === 0) continue;
    preview.linkBlocked.push(c.path);
    c.newName = null;
  }
  preview.changes = preview.changes.filter((c) => c.content || c.newName !== null);
  for (const c of preview.changes) {
    const gaps = [...(c.content ? spacedIn(spaced.get(c.path), "content") : []), ...(c.newName === null ? [] : spacedIn(spaced.get(c.path), "name"))];
    if (gaps.length > 0) c.spaced = gaps;
  }
  const taken = new Set<string>();
  const freed = new Set<string>();
  for (const c of preview.changes) {
    if (c.newName === null) continue;
    const to = await targetOf(h, c.path, c.newName, taken, freed);
    taken.add(to.toLowerCase());
    freed.add(c.path);
    c.newName = to.slice(folderOf(c.path).length);
  }
  preview.linkOnly = linkOnlyOf(h, preview.changes);
  if (preview.changes.some((c) => c.newName !== null) && !h.ports.linksFollowMoves()) preview.linksOff = true;

  const moves = preview.changes.flatMap((c): [string, string][] => (c.newName === null ? [] : [[c.path, folderOf(c.path) + c.newName]]));
  for (const [path, text] of flagged) {
    if (preview.stopped !== undefined) break;
    const after = withMovedNames(text, moves);
    const check = heldCheck(h, path);
    if (after !== text && (await check(checkPart("check", after))) === "clean") continue;
    preview.remaining.push({ path, places: await locateHeldPlaces(after, check) });
  }
  for (const path of displaced) if (!preview.remaining.some((x) => x.path === path)) preview.remaining.push({ path, places: ["outside"] });
  for (const [path, places] of stuck) {
    const had = preview.remaining.find((x) => x.path === path);
    if (had === undefined) preview.remaining.push({ path, places: [...places] });
    else had.places = placesWith(had.places, places);
  }
  const held = new Set(preview.remaining.map((x) => x.path));
  preview.unchanged = preview.unchanged.filter((path) => !held.has(path));
  return preview;
}

/** Vorher und nachher einer Notiz für den Diff der Vorschau (nur Anzeige); `null`, wenn sie nicht (mehr) zu pseudonymisieren ist. */
export async function previewNote(h: BatchHost, path: string): Promise<{ before: string; after: string; newName: string | null } | null> {
  const doc = await readDocument(h, path);
  if ("skip" in doc) return null;
  const outcome = await h.port(doc.req);
  if (outcome.kind !== "pseudonymized") return null;
  const next = rewrite(doc, outcome.result.parts);
  return next.ok ? { before: doc.split.work, after: next.text ?? doc.split.work, newName: next.name } : null;
}

// ---- 5: Schreiben ----------------------------------------------------------------------------------------------------------------------------

/** Warum eine Notiz am Ende nicht als erledigt gilt: seit der Vorschau geändert, noch am Laden oder Sichern, die Schreibmarke in einem betroffenen Feld, anders geändert als geplant (`altered`: ein anderes Plugin schrieb mit), nicht geschrieben, geschrieben, aber auf der Platte nicht bestätigt, oder ohne Entscheidung. */
export type OpenReason = "changed" | "busy" | "field" | "altered" | "failed" | "unconfirmed" | "waiting";
/** Der Grund zu einem gescheiterten Schreiben; `null`: Es ist ein Schreibfehler und zählt als solcher. Steht die Schreibmarke im Feld, hilft Warten nicht. */
export const openReason = ({ reason, error }: { reason: EditFailure; error: unknown }): OpenReason | null =>
  reason === "busy" ? (error instanceof NoteFieldError ? "field" : "busy") : error instanceof NoteAlteredError && error.changed ? "altered" : null;
/** Eine geplante Notiz (beim Import: die Quelldatei), die nicht erledigt ist: Daten für das Fenster, nie für eine Meldung. */
export interface OpenNote { path: string; reason: OpenReason }

export interface RunOutcome {
  /** Notizen, deren neuer Inhalt nachweislich auf der Platte steht, und Notizen mit neuem Namen (eine Notiz kann in beiden zählen). */
  changed: number;
  renamed: number;
  /** Übersprungen, weil seit der Vorschau geändert. */
  skipped: number;
  waiting: number;
  errors: number;
  /** Nicht umbenannt, weil eine verlinkende Notiz kein UTF-8 ist. */
  linkBlocked: number;
  /** Die Platzhalter, neben denen ein Leerzeichen (im Namen ein Bindestrich) dazukam, je Stelle einer. */
  spaced?: string[];
  /** Bearbeitete Notizen und Notizen laut Vorschau: „angehalten nach N von M“. */
  done: number;
  total: number;
  stopped?: PseudonymizeBatchStopReason | "snapshot-failed" | "links-off";
  /** Der Lauf im Schnappschuss-Ordner; fehlt, wenn nichts zu schreiben war oder die Sicherung scheiterte. */
  runId?: string;
  /** Die Sicherung liegt da, aber der Stand nach dem Lauf ließ sich nicht eintragen (etwa inzwischen gesperrt): Zurückholen nur mit ausdrücklicher Wahl. */
  snapshotIncomplete?: true;
  /** Wie in der Vorschau, mit dem Pfad nach dem Umbenennen: Daten für das Fenster, nie für eine Meldung. */
  remaining: Remaining[];
  /** In diesen Notizen kann der Klartext noch stehen. */
  open: OpenNote[];
  idsOnly?: true;
}

/** Schreibt, was die Vorschau unter `changes` nennt. Vorher werden ALLE Vorabstände versiegelt gesichert; scheitert das, wird nichts geschrieben. Wirft nicht. */
export async function writeRun(h: BatchHost, preview: RunPreview, ctl: RunControl = {}): Promise<RunOutcome> {
  const planned = new Map(preview.changes.map((c) => [c.path, c]));
  const out: RunOutcome = { changed: 0, renamed: 0, skipped: 0, waiting: 0, errors: 0, linkBlocked: preview.linkBlocked.length, done: 0, total: planned.size, remaining: preview.remaining, open: [], ...(preview.idsOnly ? { idsOnly: true as const } : {}) };
  const stayOpen = (path: string, reason: OpenReason): void => { out.open.push({ path, reason }); };
  if (planned.size === 0) return out;
  // Hier und nicht nur im Fenster: mit geplanten Umbenennungen und ausgeschaltetem Link-Nachzug wird gar nichts geschrieben.
  if (preview.changes.some((c) => c.newName !== null) && !h.ports.linksFollowMoves()) return { ...out, stopped: "links-off" };
  const blocked = new Set(preview.linkBlocked);
  const secure = [...planned.keys()];
  let run: RunHandle | null = null;
  try {
    run = await startRunSnapshot(h.app, { pluginId: h.pluginId, seal: h.seal, origin: RUN_ORIGIN });
    for (const c of preview.changes) {
      if (c.newName !== null && (await nonUtf8Linkers(h.app, c.path)).length > 0) blocked.add(c.path);
    }
    // Auch die Notizen, die nur der Link-Nachzug ändert, kommen vor dem ersten Schreiben in die Sicherung.
    for (const path of linkOnlyOf(h, preview.changes, blocked)) if (await h.ports.exists(path)) secure.push(path);
    await run.capture(secure);
  } catch {
    await run?.discard().catch(() => undefined);
    for (const path of await stillBusy(h, secure)) stayOpen(path, "busy");
    return { ...out, stopped: "snapshot-failed" };
  }
  out.runId = run.id;

  /** Was der Lauf je Pfad (vor dem Umbenennen) hinterlassen hat; ein nicht genannter trägt noch den gesicherten Stand. */
  const written = new Map<string, string>();
  /** Der Klartext, der aus den geänderten Notizen weg sein muss: Nach dem Lauf wird jede noch einmal gelesen. */
  const swapped = new Map<string, Replaced | null>();
  const spaced = new Map<string, readonly string[]>();
  /** Wo eine geschriebene Notiz jetzt liegt: Während des Laufs kann jemand sie umbenennen. */
  const places = new Map<string, () => string>();
  const placeOf = (path: string): string => places.get(path)?.() ?? path;
  const renames: { path: string; name: string; spaced: string[] }[] = [];
  /** Nur über dem gesammelten Stand schreiben: die Sicherung (Platte) und der Editor müssen ihn beide tragen. */
  const unchanged = (path: string, text: string | null | undefined): boolean => typeof text === "string" && hashOf(text) === planned.get(path)?.hash;
  const secured = run.secured();

  async function* items(): AsyncGenerator<{ key: string; req: TransformRequest; doc: Doc }> {
    for (const path of planned.keys()) {
      const doc = await readDocument(h, path);
      if ("skip" in doc && doc.skip === "busy") { stayOpen(path, "busy"); continue; }
      if ("skip" in doc || !unchanged(path, secured.get(path)) || !unchanged(path, doc.before)) { out.skipped++; stayOpen(path, "changed"); continue; }
      yield { key: path, req: doc.req, doc };
    }
  }

  const r = await pseudonymizeBatch(items(), {
    port: h.port, total: planned.size, ...(ctl.signal ? { signal: ctl.signal } : {}), ...(h.yieldToUi ? { yieldToUi: h.yieldToUi } : {}),
    onProgress: (done) => ctl.onProgress?.(done + out.skipped, planned.size),
    onItem: async (path, outcome, item) => {
      if (outcome.kind !== "pseudonymized") return;
      const next = rewrite(item.doc, outcome.result.parts);
      if (!next.ok) throw new Error("a property cannot be rewritten");
      if (next.text !== null) {
        places.set(path, h.ports.follow(path));
        const swap = await swapNote(h.ports.notes, path, item.doc.before, next.text);
        if (swap.kind === "stale") { out.skipped++; stayOpen(path, "changed"); return "skipped"; }
        // Geschrieben, aber ein betretenes Feld der Seitenleiste kann den alten Wert zurückbringen: zählt wie nicht bestätigt, der Stand bleibt zurückholbar.
        const reverting = swap.kind === "error" && swap.error instanceof NoteFieldRevertError;
        if (swap.kind === "error" && !reverting) {
          const why = openReason(swap);
          if (why === null) throw new Error("the note could not be written");
          stayOpen(path, why);
          return "skipped";
        }
        const sure = !reverting && await changeOnDisk(h.ports.notes, () => placeOf(path), item.doc.before, next.text);
        const expected = swappedText(secured.get(path) ?? item.doc.before, next.text);
        const disk = await h.ports.notes.vault.read(placeOf(path)).catch(() => expected);
        written.set(path, plainNoteText(disk) === plainNoteText(expected) ? disk : expected);
        // Unklar heißt nicht ersetzt: Die Notiz behält auch ihren Namen, der Stand bleibt aber zurückholbar.
        if (!sure) { stayOpen(path, "unconfirmed"); return "skipped"; }
        swapped.set(path, replacedIn(item.doc.before, next.text));
        spaced.set(path, spacedIn(outcome.result.spaced, "content"));
        out.changed++;
      }
      if (next.name !== null) renames.push({ path, name: next.name, spaced: spacedIn(outcome.result.spaced, "name") });
      if (next.text !== null || next.name !== null) out.done++;
      return undefined;
    },
  });
  out.waiting = r.waiting.length;
  out.errors = r.errors.length;
  for (const w of r.waiting) stayOpen(w.key, "waiting");
  for (const e of r.errors) stayOpen(e.key, "failed");
  if (r.stopped) out.stopped = r.stopped.reason;

  const moves: [string, string][] = [];
  const taken = new Set<string>();
  const inNames: string[] = [];
  for (const { path, name, spaced: gaps } of renames) {
    try {
      if (blocked.has(path) || (await nonUtf8Linkers(h.app, path)).length > 0) { blocked.add(path); continue; }
      const to = await targetOf(h, path, name, taken);
      // Während des Laufs ausgeschaltet oder erst beim Schreiben eine Umbenennung dazugekommen: nicht umbenennen, sonst fragt Obsidian je Datei.
      if (!h.ports.linksFollowMoves()) { out.stopped = "links-off"; break; }
      await run.captureMove(path, to);
      await h.ports.rename(path, to);
      taken.add(to.toLowerCase());
      moves.push([path, to]);
      inNames.push(...gaps);
      out.renamed++;
    } catch {
      out.errors++;
      stayOpen(path, "failed");
    }
  }

  try {
    const left = new Map<string, string>();
    for (const e of run.manifest().entries) {
      const origin = e.movedFrom ?? e.path;
      const expected = written.get(origin) ?? secured.get(origin);
      if (typeof expected !== "string") continue;
      // Der Stand auf der Platte zählt, wenn er nur um den Link-Nachzug der Umbenennungen abweicht; jede andere Abweichung bleibt beim Zurückholen als „geändert“ stehen.
      const disk = await h.ports.notes.vault.read(e.movedFrom === undefined ? placeOf(e.path) : e.path).catch(() => null);
      const ours = disk !== null && (disk === expected || isLinkRetargetByMoves(expected, disk, moves));
      left.set(e.path, ours ? disk : expected);
      // Eine zweite Ansicht kann den alten Stand zurückgeschrieben haben: Dann steht der Klartext wieder da.
      const replaced = swapped.get(origin);
      if (ours || replaced === undefined || (disk !== null && replaced !== null && !returned(disk, expected, replaced))) continue;
      out.changed--;
      out.done--;
      spaced.delete(origin);
      stayOpen(origin, "unconfirmed");
    }
    await run.finish(left);
  } catch {
    out.snapshotIncomplete = true;
  }

  const table = h.memory.table();
  if (table !== null && moves.length > 0 && carryKeepHere(table, moves, newIdOf(h)) !== table) {
    if ((await h.persist((current) => carryKeepHere(current, moves, newIdOf(h)))) !== undefined) out.errors++;
  }
  out.linkBlocked = blocked.size;
  const gaps = [...[...spaced.values()].flat(), ...inNames];
  if (gaps.length > 0) out.spaced = gaps;
  const movedTo = new Map(moves);
  const pathNow = <T extends { path: string }>(x: T): T => ({ ...x, path: movedTo.get(x.path) ?? placeOf(x.path) });
  out.remaining = preview.remaining.map(pathNow);
  out.open = out.open.map(pathNow);
  h.changed();
  return out;
}
