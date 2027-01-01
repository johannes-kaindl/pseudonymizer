// vendored from obsidian-kit@0.178.0, src/apps/pseudonymizer/obsidian/import-run.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Import von außerhalb des Vaults ohne Fenster (Spec pseudonymisierung-im-stapel §4 bis §6). Dieselbe Pipeline wie der Ordner-Lauf (`batch-run.ts`), nur Quelle und Schreiben sind andere: sammeln
// (`collectImport`), entscheiden (`applyDecisions`), Vorschau (`previewImport`), schreiben (`writeImport`, versiegelter Lauf, zurückholbar über `batch-undo.ts`). Kein `obsidian`-Laufzeit-Import.
//
// Klartext: Die Quelle wird nur gelesen (außerhalb des Vaults schreibt der Import nie) und nur in den Arbeitsspeicher (`ImportScan`, `ImportPreview` tragen ihn; nie speichern). In den Vault, den Plugin-Ordner, den Papierkorb, die Tabelle (außer als Eintrag der
// Entscheidungen), die Konsole, eine Meldung oder einen Fehler kommt er nie; Fehler der Ports nennen Pfade und werden darum nur als Grund gemeldet. Vor dem Schreiben prüft dieselbe Engine jedes fertige
// Ergebnis ein zweites Mal (Kit `held-places`); steht darin noch ein bekannter Wert oder offener Fund, wird die Datei NICHT importiert (anders als beim Ordner-Lauf, wo der Text schon im Vault steht).
//
// Doppelungen: weil die Quelle liegen bleibt, merkt sich das Profil jede geschriebene Datei als Hashes (Kit `import-ledger`). Bekannter Inhalt wird ausgelassen, ein bekannter Pfad mit neuem Inhalt nur auf
// ausdrückliche Wahl importiert; dazu wird nichts angehängt, was schon wörtlich in der Ziel-Notiz steht (greift auch ohne Register).
//
// Schlüssel der Entscheidungen „hier lassen“ ist je Datei und Lauf ein neutraler Name (`import-<Zufall>/<Nummer>.md`), nach dem Schreiben wandert er auf die Ziel-Notiz (`carryKeepHere`).
// Links zwischen importierten Dateien stehen während der Prüfung als neutrale Marke da und zeigen danach auf den neuen Namen.
import { frontmatterCovered, noteTransformRequest, NOTE_NAME_PART_ID, rewriteNote, splitNote, type NoteSplit } from "../../../kit/note-parts";
import { patchFrontmatter, sameKeyIn } from "../../../kit/frontmatter-patch";
import { locateFrontmatter } from "../../../kit/frontmatter";
import { appendUnderHeading } from "../../../kit/section-append";
import { quietNote } from "../../../kit/quiet-note";
import { globMatch } from "../../../kit/glob-match";
import { ledgerKey, ledgerVerdict, releaseImported, type ImportedEntry } from "../../../kit/import-ledger";
import { withMovedNames } from "../../../kit/link-retarget";
import { carryKeepHere } from "../../../kit/placeholder-moves";
import { checkPart, locateHeldPlaces } from "../../../kit/held-places";
import { PSEUDONYMIZER_PLUGIN_ID, type TransformRequest, type TransformResult } from "../../../kit/pseudonymizer-source";
import { NoteBusyError, NoteFieldRevertError, plainNoteText, readNoteText, swapNote, swappedText } from "../../../kit/note-edit";
import { previewPseudonymizeBatch, pseudonymizeBatch, type PseudonymizeBatchStopReason, type PseudonymizePort } from "../../../kit-obsidian/pseudonymizer-batch";
import { startRunSnapshot, type RunHandle } from "../../../kit-obsidian/run-snapshot";
import { strictText } from "../../../kit-obsidian/file-snapshot";
import type { FolderEntry } from "../../../kit-obsidian/folder-read-port";
import { firstFreeNameAsync } from "../../../kit/filename-policy";
import { findPlaceholders } from "../../../kit/placeholder";
import { isInFolder } from "../../../kit/folder-scope";
import { sha256Hex } from "../../../kit/sha256";
import { addOpenValues, type OpenValue } from "../core/batch-scan";
import { addNameVariants } from "../core/name-variants";
import type { SkippedFile, SkipReason } from "../core/batch-source";
import { changeOnDisk, readSaved } from "../../../kit/on-disk";
import { matchTargets, sameMoment, sourceStamp, type Stamp } from "../core/import-match";
import { importProfileProblems, type ImportProfile } from "../core/settings";
import { decisionsOf, markCandidates, marksLeftUncovered, openCandidates, planWithPatterns, withMarks, type CandidateKind, type Mark } from "../core/transform";
import { isMailNote } from "./note-actions";
import { leftUncovered, marksFor, eachPath, hashOf, heldCheck, newIdOf, openReason, placesWith, spacedIn, stillBusy, type BatchHost, type OpenNote, type OpenReason, type RunControl, type RunPreview } from "./batch-run";
import type { ImportProtocol } from "./batch-undo";
import { noteName, baseName } from "../../../kit/rel-path";

export const IMPORT_ORIGIN = "pseudonymize-import";
/** Der Quellordner: nur Dateien direkt darin werden gelesen, nichts wird geschrieben. */
export interface ImportSource {
  readdir(rel: string): Promise<FolderEntry[]>;
  readFile(rel: string): Promise<Uint8Array>;
}

/** Das Register der Profile (in den Plugin-Daten). */
export interface ImportMemory {
  all(): readonly Pick<ImportProfile, "name" | "imported">[];
  store(profile: string, imported: ImportedEntry[]): Promise<void>;
}

export interface ImportPorts {
  source(folder: string): ImportSource;
  /** Absoluter Pfad des Vaults; `null`: unbekannt (mobil). */
  vaultRoot(): string | null;
  /** Symlinks aufgelöst. */
  realPath(path: string): string;
  /** Vault-Dateiname nach der Richtlinie (mit Endung). */
  safeName(name: string): string;
  /** Legt eine Notiz unter genau diesem Pfad an (samt Ordnern), überschreibt nie, wirft sonst. */
  create(path: string, text: string): Promise<void>;
  /** Wirft den Ordner weg, wenn gar nichts darin liegt (auch nichts Verstecktes); sonst und wenn es ihn nicht gibt: nichts. */
  removeIfEmpty(folder: string): Promise<void>;
}

export type ImportHost = BatchHost & {
  importPorts: ImportPorts;
  imports: ImportMemory;
  /** Aus der Vorschau genommene Markierungen: sie halten keine Datei mehr zurück; `replaced` wird weiter ersetzt, und wo ein Wert aus `values` stehen bleibt, nennt die Vorschau die Datei. */
  released?: { values: readonly Mark[]; replaced: readonly Mark[] };
};

/** `new`: eigene Notiz; `append`: an eine Ziel-Notiz; `companion`: eigene Notiz, die in der Ziel-Notiz verlinkt wird. */
export type ImportRole = "new" | "append" | "companion";

export interface ImportFile {
  /** Dateiname im Quellordner (Klartext: nur für das Fenster). */
  source: string;
  role: ImportRole;
  stamp: Stamp;
  /** Nur bei `append`: genau ein Treffer gilt ohne Wahl; sonst wählt das Fenster aus `matches` und `sameDay`, ohne Wahl entsteht eine neue Notiz. */
  matches: string[];
  sameDay: string[];
  /** Unter diesem Namen schon einmal importiert, der Inhalt ist seitdem anders: nur auf ausdrückliche Wahl. `target`: Schlüssel der damals geschriebenen Datei. */
  previous?: { at: number; target: string };
}

interface Loaded extends ImportFile { marker: string; docKey: string; bytes: string; before: string; split: NoteSplit; req: TransformRequest }

/** Die Anfragen der gelesenen Quelldateien (für die Modell-Prüfung). */
export const importRequests = (scan: ImportScan): TransformRequest[] => (scan.files as Loaded[]).map((f) => f.req);

export interface ImportScan {
  profile: ImportProfile;
  files: ImportFile[];
  open: OpenValue[];
  skipped: SkippedFile[];
  /** Schon importiert (gleicher Inhalt). */
  known: { path: string; at: number }[];
  /** Gleicher Inhalt wie eine andere Datei dieses Laufs. */
  repeated: string[];
  /** Dateien, die nicht importiert werden: ihre Marke in Links der anderen und der Schlüssel der früher geschriebenen Datei. */
  absent: AbsentFile[];
}

/** `companion`: eine früher importierte Begleitdatei, die noch in der Ziel-Notiz verlinkt werden kann. */
export interface AbsentFile { marker: string; target?: string; companion?: { source: string; stamp: Stamp } }

export type ImportSourceError = "profile" | "desktop-only" | "inside-vault" | "unreadable";
export type ImportCollectResult =
  | { kind: "scanned"; scan: ImportScan }
  | { kind: "no-table"; reason: "locked" | "not-set-up" }
  | { kind: "source-error"; reason: ImportSourceError }
  | { kind: "cancelled" };

const loadedOf = (scan: ImportScan): Loaded[] => scan.files as Loaded[];
const fold = (path: string): string => path.normalize("NFC").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
const matches = (pattern: string, name: string): boolean => pattern !== "" && globMatch(pattern.toLowerCase(), name.toLowerCase());

/** Die Dateien des Vaults, die Ziel-Notiz sein dürfen (nie Tabelle oder Konfiguration). */
const targetFiles = (h: ImportHost): ReturnType<BatchHost["ports"]["files"]> => {
  const { tableFolder, configDir } = h.sources();
  return h.ports.files().filter((f) => ![tableFolder, configDir].some((d) => d !== "" && isInFolder(f.path, d, { root: true, recursive: true })));
};

// ---- 1 und 2: Quelle und Sammeln -------------------------------------------------------------------------------------------------------------

/** Liest die Dateien des Profils in den Arbeitsspeicher und sammelt die offenen Werte. Schreibt nichts. Wirft nicht. */
export async function collectImport(h: ImportHost, profile: ImportProfile, ctl: RunControl = {}): Promise<ImportCollectResult> {
  const table = h.memory.table();
  if (table === null) return { kind: "no-table", reason: h.memory.state() === "locked" ? "locked" : "not-set-up" };
  if (importProfileProblems(profile, h.sources().tableFolder).length > 0) return { kind: "source-error", reason: "profile" };
  const vault = h.importPorts.vaultRoot();
  if (vault === null) return { kind: "source-error", reason: "desktop-only" };
  const root = fold(h.importPorts.realPath(vault));
  const from = fold(h.importPorts.realPath(profile.sourceFolder));
  if (from === root || from.startsWith(`${root}/`)) return { kind: "source-error", reason: "inside-vault" };

  const source = h.importPorts.source(profile.sourceFolder);
  const skipped: SkippedFile[] = [];
  const skip = (path: string, reason: SkipReason): void => { skipped.push({ path, reason }); };
  const linked = (name: string): boolean => profile.rule === "append" && matches(profile.linkPattern, name);
  let names: string[];
  try {
    const entries = (await source.readdir("")).filter((e) => /\.md$/i.test(e.name) && (matches(profile.pattern, e.name) || linked(e.name)));
    for (const e of entries) if (e.kind !== "file") skip(e.name, "unreadable");
    names = entries.filter((e) => e.kind === "file").map((e) => e.name).sort();
  } catch {
    return { kind: "source-error", reason: "unreadable" };
  }

  const read: { source: string; bytes: string; before: string }[] = [];
  const done = await eachPath(h, names, ctl, async (name) => {
    try {
      const data = await source.readFile(name);
      const before = strictText(Uint8Array.from(data).buffer);
      if (before === null) { skip(name, "not-text"); return; }
      const split = splitNote(before, (yaml) => h.ports.parseYaml(yaml));
      if (isMailNote(split)) skip(name, "mail");
      // Eine Eigenschaft, die nicht an die Prüfung geht, trüge Klartext in den Vault.
      else if (split.skipped.length > 0 || !frontmatterCovered(split, (yaml) => h.ports.parseYaml(yaml))) skip(name, "properties");
      else read.push({ source: name, bytes: sha256Hex(data), before });
    } catch {
      skip(name, "unreadable");
    }
  });
  if (!done) return { kind: "cancelled" };

  const nonce = newIdOf(h)();
  const markers = read.map((r, i): [string, string] => [r.source, `zzimport${i}x.md`]);
  const open = new Map<string, OpenValue>();
  const patterns = (await h.patterns?.()) ?? null;
  const ledger = h.imports.all().find((p) => p.name === profile.name)?.imported ?? [];
  const known: ImportScan["known"] = [];
  const repeated: string[] = [];
  const absent: ImportScan["absent"] = [];
  const seen = new Set<string>();
  const files: Loaded[] = [];
  for (const [i, r] of read.entries()) {
    const marker = `zzimport${i}x`;
    const verdict = ledgerVerdict(ledger, r.bytes, r.source);
    if (verdict.kind === "known") {
      known.push({ path: r.source, at: verdict.at });
      const companion = linked(r.source) ? { source: r.source, stamp: sourceStamp(profile, r.source, splitNote(r.before, (yaml) => h.ports.parseYaml(yaml)).data) } : undefined;
      absent.push({ marker, target: verdict.target, ...(companion === undefined ? {} : { companion }) });
      continue;
    }
    if (seen.has(r.bytes)) { repeated.push(r.source); absent.push({ marker }); continue; }
    seen.add(r.bytes);
    const previous = verdict.kind === "changed" ? { at: verdict.at, target: verdict.target } : undefined;
    const split = splitNote(withMovedNames(plainNoteText(r.before), markers), (yaml) => h.ports.parseYaml(yaml));
    const docKey = `import-${nonce}/${i}.md`;
    const req: TransformRequest = { ...noteTransformRequest(PSEUDONYMIZER_PLUGIN_ID, r.source, split), documentKey: docKey, acceptStuck: true, acceptSpaced: true };
    const role: ImportRole = linked(r.source) ? "companion" : profile.rule;
    const stamp = sourceStamp(profile, r.source, split.data);
    const found = role === "append" ? matchTargets(profile, stamp, targetFiles(h)) : { matches: [], sameDay: [] };
    const plan = await planWithPatterns(req, table, decisionsOf(table), h.rules(), h.memory.language(), patterns);
    // Die Quelldatei bleibt im Quellordner liegen.
    if (plan.incomplete) { skip(r.source, "unchecked"); absent.push({ marker }); continue; }
    addOpenValues(open, docKey, req.parts, openCandidates(plan.candidates, h.autoIds?.() ?? false));
    addNameVariants(open, docKey, req.parts, plan, table, decisionsOf(table));
    files.push({ ...r, role, stamp, ...found, marker, docKey, split, req, ...(previous === undefined ? {} : { previous }) });
  }
  return { kind: "scanned", scan: { profile, files, open: [...open.values()], skipped, known, repeated, absent } };
}

/** Was beim Suchen nach einer Markierung herauskam: die offenen Werte und, wenn es keine gibt, warum nicht (`problem` leer: keine freie Stelle). */
export interface MarkSearch { values: OpenValue[]; problem?: "locked" | "failed" | "unchecked" | "partly" }

/** Die Arten, die eine Markierung im Import tragen kann. Telefon, IBAN und Nummern schlägt die Engine nicht in der Tabelle nach: sie gelten, weil der Lauf die Markierungen mitgibt (`ImportHost.marking`). */
export const IMPORT_MARK_KINDS: readonly CandidateKind[] = ["person", "organisation", "mail", "address", "phone", "iban", "number"];

/** Die Stellen, die der Mensch in der Vorschau von Hand markiert hat („Weitere Namen markieren“): jeder Wortlaut an allen freien Stellen der Dateien, die dieser Import schreibt, als offene Werte
 *  (mit den Schlüsseln der Dateien, damit „hier lassen“ wie bei den übrigen Funden auf die Ziel-Notiz wandert). Was die Tabelle schon kennt, ein offener Fund schon belegt oder eine frühere Entscheidung
 *  (hier oder immer lassen) behält, kommt nicht noch einmal vor. Schreibt nichts; die Antworten legt `applyDecisions` in EINEM `persist` ab, danach ersetzt die Vorschau die Stellen wie jeden bekannten Wert. Wirft nicht. */
export async function findImportMarks(h: ImportHost, scan: ImportScan, marks: readonly Mark[], again: ReadonlySet<string> = new Set(), active: readonly Mark[] = []): Promise<MarkSearch> {
  const table = h.memory.table();
  if (table === null) return { values: [], problem: "locked" };
  const usable = marks.filter((m) => IMPORT_MARK_KINDS.includes(m.kind));
  if (usable.length === 0) return { values: [] };
  const open = new Map<string, OpenValue>();
  const decisions = decisionsOf(table);
  let unchecked = false;
  let partly = false;
  const wanted = (c: { kind: CandidateKind; value: string }): boolean => usable.some((m) => m.kind === c.kind && (m.value === c.value || m.value.replace(/[_-]/g, " ") === c.value));
  try {
    const patterns = (await h.patterns?.()) ?? null;
    for (const file of loadedOf(scan).filter((f) => f.previous === undefined || again.has(f.source))) {
      const plan = await planWithPatterns(file.req, table, decisions, h.rules(), h.memory.language(), patterns);
      if (plan.incomplete) { unchecked = true; continue; }
      // Mit den schon aktiven Markierungen zusammen: der längere Wortlaut bekommt die Stelle.
      const all = marksFor([...active, ...usable], decisions, file.docKey);
      if (marksLeftUncovered(file.req, withMarks(file.req, plan, all), marksFor(usable, decisions, file.docKey))) partly = true;
      const found = markCandidates(file.req, plan, all).filter((c) => wanted(c) && !decisions.isException(c.value) && !decisions.keepHere(file.docKey, c.value));
      addOpenValues(open, file.docKey, file.req.parts, found);
    }
  } catch {
    return { values: [], problem: "failed" };
  }
  const values = [...open.values()];
  if (partly) return { values, problem: "partly" };
  return values.length === 0 && unchecked ? { values, problem: "unchecked" } : { values };
}

// ---- Zusammensetzen (Vorschau und Schreiben) ---------------------------------------------------------------------------------------------------

type Result = Pick<TransformResult, "parts" | "spaced" | "stuck">;

export interface ImportTarget {
  path: string;
  /** Eine vorhandene Notiz wird verlängert; sonst entsteht eine neue. */
  existing: boolean;
  /** Der Stand der vorhandenen Notiz (`""` bei einer neuen). */
  before: string;
  after: string;
  sources: string[];
}

interface Composed {
  targets: ImportTarget[];
  /** Je Quelle: die Ziel-Notiz und der Text, der aus ihr hineinkommt. */
  pieces: Map<string, { target: string; text: string }>;
  errors: string[];
  /** Obsidian lud oder sicherte die Ziel-Notiz gerade: nichts zusammengesetzt. */
  busy: string[];
  remaining: RunPreview["remaining"];
  /** Unter `remaining`, weil ein markierter Wert nur teilweise ersetzt würde. */
  partlyMarked: string[];
  /** Werden geschrieben, obwohl ein Wert stehen bleibt, dessen Markierung in der Vorschau entfernt wurde. */
  stays: string[];
  /** Begleitdateien, für die keine eine Ziel-Notiz eindeutig ist, und Ziel-Notizen, deren Listenfeld keine Textliste ist. */
  unlinked: string[];
  /** Nicht importiert, weil der Text schon wörtlich in der Ziel-Notiz steht (oder eine gleiche Notiz unter dem Namen liegt). */
  present: string[];
  /** Früher importierte Begleitdateien, deren Link jetzt in die Ziel-Notiz kommt. */
  linkedEarlier: string[];
  /** Unter `errors`, weil die Vorlage des Profils nicht im Vault liegt. */
  noTemplate: string[];
  /** Kurze Texte, die schon in der Ziel-Notiz stehen und trotzdem angehängt werden (zum Vergleichen zu kurz). */
  shortRepeat: string[];
  /** Lange Texte, die an anderer Stelle der Ziel-Notiz stehen (nicht unter der Überschrift) und angehängt werden. */
  elsewhere: string[];
}

/** Zum Vergleichen: die Ziele von Links auf die Dateien dieses Imports leer, sie heißen bei jedem Import anders (Marke, Name oder die Ziel-Datei eines früheren Laufs, auch eine nummerierte). Nur genau diese Namen:
 *  eine Zahl hinter einem eigenen Namen („Protokoll 2024“) ist sonst ein fremdes Ziel. Alle anderen Ziele, Ordner und Anzeigetexte zählen. */
function comparer(own: readonly string[]): (text: string) => string {
  const fold = (name: string): string => baseName(name).replace(/\.md$/i, "").normalize("NFC").trim().toLowerCase();
  const names = new Set(own.map(fold));
  const isOwn = (target: string): boolean => names.has(fold(target));
  // Eine Notiz von vor dem unsichtbaren Zeichen ist dieselbe wie eine mit ihm.
  return (text) => plainNoteText(text).replaceAll("\u2060", "").replace(/(\[\[(?:[^[\]\n|#^]*\/)?)([^[\]\n|#^/]*)/g, (whole: string, open: string, target: string) => (isOwn(target) ? open : whole)).trim();
}

/** Kürzere Texte (ohne eigene Link-Ziele) gelten nicht als „steht schon da“: „Ja, so.“ träfe in fast jeder Notiz. */
const MIN_COMPARED = 40;
const SECTION_END = "zzpseusectionend";
const HEADING_LINE = /^ {0,3}#{1,6}[ \t]/;

/** Der Abschnitt unter der Überschrift des Profils (ohne: die ganze Notiz; fehlt sie: nichts). Überschriften, die der Text selbst mitbringt, beenden ihn nicht, auch nicht dieselbe wie die des Profils
 *  (die erste in der Notiz ist die des Profils). */
function sectionUnder(note: string, heading: string, piece: string): string {
  if (heading === "") return note;
  const title = heading.replace(/^#+/, "").trim();
  const isTitle = (l: string): boolean => HEADING_LINE.test(l) && l.replace(/^[ #\t]+|[ #\t]+$/g, "") === title;
  const own = new Set(piece.split(/\r?\n/).filter((l) => HEADING_LINE.test(l)));
  const lineList = note.split(/\r?\n/);
  const first = lineList.findIndex(isTitle);
  const masked = lineList.map((l, i) => (i !== first && own.has(l) ? `\u0001${l}` : l)).join("\n");
  const probe = appendUnderHeading(masked, heading, SECTION_END);
  if (probe.created) return "";
  const lines = probe.text.slice(0, probe.text.indexOf(SECTION_END)).split("\n");
  let start = lines.length - 1;
  while (start >= 0 && !isTitle(lines[start] ?? "")) start--;
  return lines.slice(start + 1).join("\n").replaceAll("\u0001", "");
}

/** Steht `piece` als ganze Zeilen schon in `section`? */
function alreadyIn(bare: (text: string) => string, section: string, piece: string): boolean {
  const wanted = bare(piece);
  return wanted !== "" && `\n${bare(section)}\n`.includes(`\n${wanted}\n`);
}

/** Ergänzt Links im Listenfeld; `null`: das Feld trägt etwas anderes als Text oder eine Textliste. */
function withLinks(h: ImportHost, text: string, field: string, links: readonly string[]): string | null {
  if (links.length === 0) return text;
  const block = text.startsWith("---") ? locateFrontmatter(plainNoteText(text)) : null;
  let current: unknown;
  try {
    const all = (block === null ? null : (h.ports.parseYaml(block.raw) as Record<string, unknown> | null)) ?? {};
    const key = sameKeyIn(Object.keys(all), field);
    current = key === undefined ? undefined : all[key];
  } catch { return null; }
  const list = current === undefined || current === null || current === "" ? [] : Array.isArray(current) ? current : [current];
  if (!list.every((x): x is string => typeof x === "string")) return null;
  const next = [...list, ...links.filter((l) => !list.includes(l))];
  if (next.length === list.length) return text;
  const patched = patchFrontmatter(text, { set: { [field]: next }, protect: [], create: true, listStyle: "block" });
  return patched.ok ? patched.content : null;
}

/** Der Text unter der Überschrift des Profils; ohne Überschrift ans Ende der Notiz (Zeilenende der Notiz bleibt). */
function withBody(text: string, heading: string, body: string): string {
  if (heading !== "") return appendUnderHeading(text, heading, body).text;
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const base = text.replace(/(?:\r?\n)+$/, "");
  const added = body.replace(/^(?:[ \t]*\r?\n)+/, "").replace(/\s+$/, "").split(/\r?\n/);
  return [...(base === "" ? [] : [base, ""]), ...added, ""].join(eol);
}

/** Die neue Notiz ohne Ziel: Vorlage (oder die Eigenschaften der Quelle), Datum, Text unter der Überschrift. */
function fallbackNote(profile: ImportProfile, template: string, head: string, body: string, stamp: Stamp): string {
  let base = template === "" ? head : template;
  if (stamp.date !== null) {
    const dated = patchFrontmatter(base, { ensure: { [profile.dateField]: stamp.date }, create: true });
    if (dated.ok) base = dated.content;
  }
  return withBody(base, profile.heading, body);
}

async function compose(h: ImportHost, scan: ImportScan, results: ReadonlyMap<string, Result>, choices: ReadonlyMap<string, string | null>): Promise<Composed> {
  const { profile } = scan;
  const out: Composed = { targets: [], pieces: new Map(), errors: [], busy: [], remaining: [], partlyMarked: [], stays: [], unlinked: [], present: [], linkedEarlier: [], shortRepeat: [], elsewhere: [], noTemplate: [] };
  const files = loadedOf(scan);
  const ready: { file: Loaded; content: string; name: string }[] = [];
  for (const file of files) {
    const result = results.get(file.docKey);
    if (result === undefined) continue;
    const { parts, stuck } = result;
    if (h.marks !== undefined && (await leftUncovered(h, file.req, h.marks))) { out.remaining.push({ path: file.source, places: ["outside"] }); out.partlyMarked.push(file.source); continue; }
    const next = rewriteNote(file.split, parts);
    if (!next.ok) { out.errors.push(file.source); continue; }
    const name = h.importPorts.safeName(parts.find((p) => p.id === NOTE_NAME_PART_ID)?.value ?? file.source);
    // Was wirklich in den Vault käme: beim Anhängen an eine vorhandene Notiz nur der Text, sonst die ganze Notiz samt Name.
    const onlyBody = file.role === "append" && targetOfChoice(file, choices) !== null;
    const written = onlyBody ? splitNote(next.text, null).body : `${name.replace(/\.md$/i, "")}\n\n${next.text}`;
    const verdict = await heldCheck(h, file.docKey)(checkPart("check", written));
    if (verdict === "failed") { out.errors.push(file.source); continue; }
    if (verdict === "found") { out.remaining.push({ path: file.source, places: placesWith(await locateHeldPlaces(written, heldCheck(h, file.docKey)), stuck) }); continue; }
    if (h.released !== undefined && (await leftUncovered(h, file.req, h.released.values, h.released.replaced))) out.stays.push(file.source);
    // Text aus der Datei bleibt in der Notiz Text; die Vorlage und die Ziel-Notiz bleiben, wie sie sind.
    ready.push({ file, content: quietNote(next.text, "", (yaml) => h.ports.parseYaml(yaml)), name });
  }

  const taken = new Set<string>();
  const freeIn = async (folder: string, name: string): Promise<string> => {
    const prefix = `${folder}/`;
    const free = await firstFreeNameAsync(name, "file", async (c) => taken.has((prefix + c).toLowerCase()) || h.ports.exists(prefix + c));
    taken.add((prefix + free).toLowerCase());
    return prefix + free;
  };
  const paths = new Map<Loaded, string>();
  const existing = new Set<string>();
  const twins = new Set<Loaded>();
  // Was frühere Läufe dieses Profils geschrieben haben: ihre Namen (auch nummerierte) sind eigene.
  const ledger = h.imports.all().find((p) => p.name === profile.name)?.imported ?? [];
  const earlier = new Map<string, string>(scan.absent.length === 0 && ledger.length === 0 && !files.some((f) => f.previous) ? [] : h.ports.files().map((f): [string, string] => [ledgerKey(f.path), f.path]));
  const bare = comparer([
    ...files.map((f) => f.marker), ...scan.absent.map((a) => a.marker), ...ready.map((r) => r.name),
    ...[...files.map((f) => f.previous?.target), ...scan.absent.map((a) => a.target)].flatMap((t) => earlier.get(t ?? "") ?? []),
    ...ledger.flatMap((e) => earlier.get(e.target) ?? []),
  ]);
  for (const { file, name, content } of ready) {
    // Ohne Register (vergessen, neues Profil): liegt unter dem Namen schon eine Notiz mit genau diesem Inhalt, entsteht keine zweite.
    const same = `${profile.targetFolder}/${name}`;
    if (file.role !== "append" && (await h.ports.exists(same))) {
      // Kommt die vorhandene Notiz nicht zur Ruhe, weiß niemand, ob es dieselbe ist: Die Datei wartet, statt eine zweite Notiz anzulegen.
      const there = await readSaved(h.ports.notes, same).catch((error: unknown) => (error instanceof NoteBusyError ? null : ""));
      if (there === null || bare(there) === bare(content)) {
        twins.add(file);
        paths.set(file, same);
        (there === null ? out.busy : out.present).push(file.source);
        continue;
      }
    }
    const chosen = file.role === "append" ? targetOfChoice(file, choices) : null;
    // Eine Notiz, die ein früherer Lauf angelegt und nicht gemerkt hat (nicht bestätigt, Speichern gescheitert), trägt den Text schon: keine zweite daneben.
    const fallback = `${profile.fallbackFolder}/${name}`;
    if (file.role === "append" && chosen === null && (await h.ports.exists(fallback))) {
      const there = await readSaved(h.ports.notes, fallback).catch((error: unknown) => (error instanceof NoteBusyError ? null : ""));
      const { body } = splitNote(content, null);
      if (there === null || (bare(body).length >= MIN_COMPARED && alreadyIn(bare, sectionUnder(there, profile.heading, body), body))) {
        twins.add(file);
        paths.set(file, fallback);
        (there === null ? out.busy : out.present).push(file.source);
        continue;
      }
    }
    if (chosen !== null) { paths.set(file, chosen); existing.add(chosen); }
    else paths.set(file, await freeIn(file.role === "append" ? profile.fallbackFolder : profile.targetFolder, name));
  }

  // Marken auf die neuen Namen. Eine Datei, die nicht importiert wird, bekommt einen neutralen Namen, nie ihren alten.
  // Eine früher importierte Datei behält ihre Ziel-Datei, wenn es sie noch gibt.
  const moves = [
    ...files.map((f, i): [string, string] => [`${f.marker}.md`, paths.get(f) ?? earlier.get(f.previous?.target ?? "") ?? `import-${i}.md`]),
    ...scan.absent.map((a, i): [string, string] => [`${a.marker}.md`, earlier.get(a.target ?? "") ?? `import-${files.length + i}.md`]),
  ];
  const links = new Map<Loaded, string[]>();
  const writing = ready.filter((r) => !twins.has(r.file));
  const ownersOf = (stamp: Stamp): typeof writing => writing.filter((r) => r.file.role === "append" && (sameMoment(profile, r.file.stamp, stamp) || sameMoment(profile, stamp, r.file.stamp)));
  // Was verlinkt werden soll: gemeldet wird erst, was nach dem Zusammensetzen wirklich in der Ziel-Notiz steht.
  const wanted: { source: string; owner: Loaded; link: string; earlier: boolean }[] = [];
  const link = (source: string, owner: Loaded, path: string, earlier: boolean): void => {
    const text = `[[${noteName(path)}]]`;
    links.set(owner, [...(links.get(owner) ?? []), text]);
    wanted.push({ source, owner, link: text, earlier });
  };
  for (const { file } of ready) {
    if (file.role !== "companion") continue;
    const owners = ownersOf(file.stamp);
    const owner = owners.length === 1 ? owners[0] : undefined;
    // Eine Begleitdatei, die schon als gleiche Notiz liegt, hat ohne Ziel-Notiz in diesem Lauf nichts zu melden.
    if (owner !== undefined) link(file.source, owner.file, paths.get(file) ?? "", false);
    else if (!twins.has(file) || owners.length > 1) out.unlinked.push(file.source);
  }
  // Früher importierte Begleitdateien (bekannt oder geändert und nicht noch einmal gewählt): ihre Notiz bekommt den Link, sonst stünde sie nirgends.
  const earlierCompanions = [
    ...scan.absent.flatMap((a) => (a.companion === undefined ? [] : [{ ...a.companion, target: a.target }])),
    ...files.flatMap((f) => (f.role === "companion" && f.previous !== undefined && !results.has(f.docKey) ? [{ source: f.source, stamp: f.stamp, target: f.previous.target }] : [])),
  ];
  for (const companion of earlierCompanions) {
    const owners = ownersOf(companion.stamp);
    if (owners.length === 0) continue;
    const owner = owners.length === 1 ? owners[0] : undefined;
    const path = earlier.get(companion.target ?? "");
    if (owner === undefined || path === undefined) { out.unlinked.push(companion.source); continue; }
    link(companion.source, owner.file, path, true);
  }

  let template: string | null = null;
  /** Je Ziel-Notiz die Texte dieses Laufs: gleiche Quellen hängen nur einmal an, egal wie kurz. */
  const added = new Map<string, Set<string>>();
  const byPath = new Map<string, ImportTarget>();
  const linked = new Set<Loaded>();
  /** Ziel-Notizen, deren Listenfeld keine Links aufnimmt. */
  const refused = new Set<Loaded>();
  /** Ausgelassen, weil der Text schon da steht: der Stand der Notiz, in dem der Link stehen kann. */
  const there = new Map<Loaded, string>();
  for (const { file, content: marked } of writing) {
    const path = paths.get(file) as string;
    const content = withMovedNames(marked, moves);
    const { body } = splitNote(content, null);
    try {
      let target = byPath.get(path);
      let after: string;
      let piece = content;
      if (file.role !== "append") after = content;
      else if (existing.has(path)) {
        const before = target?.before ?? (await readSaved(h.ports.notes, path));
        if (target === undefined && !(await h.ports.isText(path))) throw new Error("not text");
        const twin = added.get(path)?.has(bare(body)) === true;
        const inSection = alreadyIn(bare, sectionUnder(before, profile.heading, body), body);
        const long = bare(body).length >= MIN_COMPARED;
        if (twin || (inSection && long)) { out.present.push(file.source); there.set(file, target?.after ?? before); continue; }
        if (inSection) out.shortRepeat.push(file.source);
        else if (long && alreadyIn(bare, before, body)) out.elsewhere.push(file.source);
        added.set(path, (added.get(path) ?? new Set()).add(bare(body)));
        after = withBody(target?.after ?? before, profile.heading, body);
        target ??= { path, existing: true, before, after: before, sources: [] };
        piece = body;
      } else {
        if (profile.template !== "" && template === null && !(await h.ports.exists(profile.template))) { out.errors.push(file.source); out.noTemplate.push(file.source); continue; }
        if (profile.template !== "" && template === null) template = plainNoteText(await readNoteText(h.ports.notes, profile.template));
        after = fallbackNote(profile, template ?? "", content.slice(0, content.length - body.length), body, file.stamp);
      }
      const add = links.get(file) ?? [];
      const linkedText = withLinks(h, after, profile.listField, add);
      if (linkedText === null) { out.unlinked.push(file.source); refused.add(file); }
      else linked.add(file);
      target ??= { path, existing: false, before: "", after: "", sources: [] };
      target.after = linkedText ?? after;
      target.sources.push(file.source);
      byPath.set(path, target);
      out.pieces.set(file.source, { target: path, text: piece });
    } catch (error) {
      (error instanceof NoteBusyError ? out.busy : out.errors).push(file.source);
    }
  }
  for (const w of wanted) {
    if (linked.has(w.owner)) { if (w.earlier) out.linkedEarlier.push(w.source); }
    else if (!refused.has(w.owner) && there.get(w.owner)?.includes(w.link) !== true) out.unlinked.push(w.source);
  }
  out.targets = [...byPath.values()];
  return out;
}

/** Die gewählte Ziel-Notiz: eine Wahl aus den angebotenen, sonst der einzige Treffer; `null`: neue Notiz. */
function targetOfChoice(file: ImportFile, choices: ReadonlyMap<string, string | null>): string | null {
  const chosen = choices.get(file.source);
  if (chosen === undefined) return file.matches.length === 1 ? (file.matches[0] ?? null) : null;
  return chosen !== null && (file.matches.includes(chosen) || file.sameDay.includes(chosen)) ? chosen : null;
}

// ---- 4: Vorschau -----------------------------------------------------------------------------------------------------------------------------

/** Wie `RunPreview`, damit das Vorschau-Fenster des Ordner-Laufs gilt: `changes[].path` ist die Quelldatei, `newName` die Ziel-Notiz. */
export interface ImportPreview extends RunPreview {
  scan: ImportScan;
  choices: ReadonlyMap<string, string | null>;
  targets: ImportTarget[];
  pieces: Map<string, { target: string; text: string }>;
  unlinked: string[];
  present: string[];
  linkedEarlier: string[];
  shortRepeat: string[];
  elsewhere: string[];
  noTemplate: string[];
  partlyMarked: string[];
  stays: string[];
  /** Die ausdrücklich noch einmal gewählten unter den geänderten Dateien. */
  again: ReadonlySet<string>;
}

const items = (files: readonly Loaded[]): { key: string; req: TransformRequest }[] => files.map((f) => ({ key: f.source, req: f.req }));

/** Die Platzhalter mit neuem Leerzeichen; beim Anhängen (`appended`) kommt der Name der Quelle nicht in den Vault. */
const gapsOf = (result: Result | undefined, appended: boolean): string[] => [...spacedIn(result?.spaced, "content"), ...(appended ? [] : spacedIn(result?.spaced, "name"))];

/** Was der Import täte. Nichts wird geschrieben. `choices`: je Quelldatei die Ziel-Notiz oder `null` (neue Notiz). `again`: geänderte, früher importierte Dateien, die ausdrücklich noch einmal hinein sollen. */
export async function previewImport(h: ImportHost, scan: ImportScan, choices: ReadonlyMap<string, string | null> = new Map(), ctl: RunControl = {}, again: ReadonlySet<string> = new Set()): Promise<ImportPreview> {
  const results = new Map<string, TransformResult>();
  const port: PseudonymizePort = async (req) => {
    const outcome = await h.port(req);
    if (outcome.kind === "pseudonymized") results.set(req.documentKey, outcome.result);
    return outcome;
  };
  const files = loadedOf(scan).filter((f) => f.previous === undefined || again.has(f.source));
  const r = await previewPseudonymizeBatch(items(files), {
    port, total: files.length, ...(ctl.signal ? { signal: ctl.signal } : {}), ...(h.yieldToUi ? { yieldToUi: h.yieldToUi } : {}),
    onProgress: (done) => ctl.onProgress?.(done, files.length),
  });
  const c = await compose(h, scan, results, choices);
  const changes = files.flatMap((f) => {
    const piece = c.pieces.get(f.source);
    const result = results.get(f.docKey);
    const gaps = gapsOf(result, c.targets.some((t) => t.existing && t.sources.includes(f.source)));
    return piece === undefined ? [] : [{ path: f.source, hash: f.bytes, content: true, newName: piece.target, applied: result?.applied ?? 0, ...(gaps.length > 0 ? { spaced: gaps } : {}) }];
  });
  return {
    scan, choices, again, targets: c.targets, pieces: c.pieces, unlinked: c.unlinked, present: c.present, linkedEarlier: c.linkedEarlier, shortRepeat: c.shortRepeat, elsewhere: c.elsewhere, noTemplate: c.noTemplate, partlyMarked: c.partlyMarked, stays: c.stays, changes, unchanged: [], waiting: r.waiting.map((w) => w.key), errors: [...c.errors, ...c.busy, ...r.errors.map((e) => e.key)],
    skipped: [...scan.skipped], uncovered: [], partial: [], remaining: c.remaining, linkOnly: [], linkBlocked: [], ...(r.stopped ? { stopped: r.stopped.reason } : {}),
  };
}

/** Vorher (Quelle, Klartext) und nachher (was aus ihr in den Vault kommt) für den Diff der Vorschau. */
export function importDiff(preview: ImportPreview, source: string): { before: string; after: string; newName: string | null } | null {
  const file = loadedOf(preview.scan).find((f) => f.source === source);
  const piece = preview.pieces.get(source);
  return file === undefined || piece === undefined ? null : { before: plainNoteText(file.before), after: piece.text, newName: piece.target };
}

// ---- 5: Schreiben ----------------------------------------------------------------------------------------------------------------------------

export interface ImportOutcome {
  /** Neue und verlängerte Notizen, deren Text nachweislich auf der Platte steht. */
  created: number;
  appended: number;
  /** Geschrieben, aber nicht gemerkt (Speichern der Plugin-Daten gescheitert). */
  unremembered: number;
  /** Nicht geschrieben, weil Quelle oder Ziel-Notiz seit der Vorschau geändert sind. */
  skipped: number;
  waiting: number;
  errors: number;
  /** Nicht importiert, weil ein Name stehen geblieben wäre. */
  held: number;
  /** Die Platzhalter, neben denen ein Leerzeichen (im Namen ein Bindestrich) dazukam, je Stelle einer. */
  spaced?: string[];
  /** Quelldateien, die nicht als importiert gelten; der nächste Import bietet sie wieder an (nur für das Fenster). */
  open: OpenNote[];
  stopped?: PseudonymizeBatchStopReason | "snapshot-failed";
  runId?: string;
  snapshotIncomplete?: true;
  protocol?: ImportProtocol;
}

function protocolOf(profile: ImportProfile, targets: readonly ImportTarget[], pieces: Composed["pieces"]): ImportProtocol {
  const kinds: Record<string, number> = {};
  const written = new Set(targets.map((t) => t.path));
  let files = 0;
  for (const piece of pieces.values()) {
    if (!written.has(piece.target)) continue;
    files++;
    for (const p of findPlaceholders(piece.text)) {
      const kind = p.field ?? p.carrier ?? "other";
      kinds[kind] = (kinds[kind] ?? 0) + 1;
    }
  }
  return { profile: profile.name, files, kinds, targets: targets.map((t) => t.path) };
}

/** Die Ordner, die es vor dem Schreiben nicht gibt, die tiefsten zuerst. */
async function missingFolders(h: ImportHost, targets: readonly ImportTarget[]): Promise<string[]> {
  const out = new Set<string>();
  for (const target of targets.filter((t) => !t.existing)) {
    const segments = target.path.split("/").slice(0, -1);
    for (let n = segments.length; n > 0; n--) {
      const folder = segments.slice(0, n).join("/");
      if (await h.ports.exists(folder)) break;
      out.add(folder);
    }
  }
  return [...out].sort((a, b) => b.split("/").length - a.split("/").length);
}

/** Schreibt, was die Vorschau unter `changes` nennt: Ziel-Notizen (vorher versiegelt gesichert), dann je geschriebener Notiz der Eintrag im Register. Die Quelle wird nicht angefasst. Bei Abbruch oder Sperre während der Ersetzung wird nichts geschrieben. Wirft nicht. */
export async function writeImport(h: ImportHost, preview: ImportPreview, ctl: RunControl = {}): Promise<ImportOutcome> {
  const { scan } = preview;
  const { profile } = scan;
  const out: ImportOutcome = { created: 0, appended: 0, unremembered: 0, skipped: 0, waiting: 0, errors: 0, held: preview.remaining.length, open: [] };
  const stayOpen = (sources: readonly string[], reason: OpenReason): void => { out.open.push(...sources.map((path) => ({ path, reason }))); };
  const changedSince = (sources: readonly string[]): void => { out.skipped += sources.length; stayOpen(sources, "changed"); };
  const source = h.importPorts.source(profile.sourceFolder);
  const unchanged = async (file: Loaded): Promise<boolean> => source.readFile(file.source).then((data) => sha256Hex(data) === file.bytes, () => false);
  const planned = new Set(preview.changes.map((c) => c.path));
  const files: Loaded[] = [];
  for (const file of loadedOf(scan)) {
    if (!planned.has(file.source)) continue;
    if (await unchanged(file)) files.push(file);
    else changedSince([file.source]);
  }
  if (files.length === 0) return out;

  const results = new Map<string, Result>();
  const r = await pseudonymizeBatch(files.map((file) => ({ key: file.source, req: file.req, file })), {
    port: h.port, total: files.length, ...(ctl.signal ? { signal: ctl.signal } : {}), ...(h.yieldToUi ? { yieldToUi: h.yieldToUi } : {}),
    onProgress: (done) => ctl.onProgress?.(done, files.length),
    onItem: (_key, outcome, item) => { if (outcome.kind === "pseudonymized") results.set(item.file.docKey, outcome.result); },
  });
  out.waiting = r.waiting.length;
  out.errors = r.errors.length;
  stayOpen(r.waiting.map((w) => w.key), "waiting");
  stayOpen(r.errors.map((e) => e.key), "failed");
  if (r.stopped) return { ...out, stopped: r.stopped.reason };

  // Nur die Dateien dieses Schritts zusammensetzen, mit der Ziel-Wahl der Vorschau (ein inzwischen dazugekommener zweiter Treffer ändert sie nicht).
  const choices = new Map(files.map((f) => [f.source, preview.targets.find((t) => t.existing && t.sources.includes(f.source))?.path ?? null]));
  const c = await compose(h, scan, results, choices);
  out.errors += c.errors.length;
  stayOpen(c.errors, "failed");
  stayOpen(c.busy, "busy");
  out.held += c.remaining.length;
  out.skipped += c.present.length;
  const seen = new Map(preview.targets.filter((t) => t.existing).map((t) => [t.path, hashOf(t.before)]));
  const targets = c.targets.filter((t) => {
    const ok = !t.existing || seen.get(t.path) === hashOf(t.before);
    if (!ok) changedSince(t.sources);
    return ok;
  });
  if (targets.length === 0) return out;

  let run: RunHandle | null = null;
  const folders = await missingFolders(h, targets);
  const protocol = { ...protocolOf(profile, targets, c.pieces), ...(folders.length === 0 ? {} : { folders }) };
  try {
    run = await startRunSnapshot(h.app, { pluginId: h.pluginId, seal: h.seal, origin: IMPORT_ORIGIN, meta: { import: protocol } });
    await run.capture(targets.map((t) => t.path));
  } catch {
    await run?.discard().catch(() => undefined);
    const busy = new Set(await stillBusy(h, targets.map((t) => t.path)));
    for (const t of targets) if (busy.has(t.path)) stayOpen(t.sources, "busy");
    return { ...out, stopped: "snapshot-failed" };
  }

  const left = new Map<string, string>();
  const moves: [string, string][] = [];
  for (const target of targets) {
    if (ctl.signal?.aborted === true) { out.stopped = "aborted"; break; }
    // Geschrieben, aber ein betretenes Feld der Seitenleiste kann den alten Wert zurückbringen: zählt wie nicht bestätigt, der Stand bleibt zurückholbar.
    let reverting = false;
    try {
      if (target.existing) {
        // Gesichert ist der Stand der Platte: weicht er vom gezeigten ab (ungespeicherte Eingabe im Editor), schriebe das Zurückholen einen anderen Stand, als hier stand.
        if (hashOf(run.secured().get(target.path) ?? "") !== hashOf(target.before)) { changedSince(target.sources); continue; }
        const swap = await swapNote(h.ports.notes, target.path, target.before, target.after);
        if (swap.kind === "stale") { changedSince(target.sources); continue; }
        reverting = swap.kind === "error" && swap.error instanceof NoteFieldRevertError;
        if (swap.kind === "error" && !reverting) {
          const why = openReason(swap);
          if (why === null) throw new Error("the note could not be written");
          stayOpen(target.sources, why);
          continue;
        }
        const expected = swappedText(run.secured().get(target.path) ?? target.before, target.after);
        const disk = await h.ports.notes.vault.read(target.path).catch(() => expected);
        left.set(target.path, plainNoteText(disk) === plainNoteText(expected) ? disk : expected);
      } else {
        if (await h.ports.exists(target.path)) { changedSince(target.sources); continue; }
        await h.importPorts.create(target.path, target.after);
        left.set(target.path, target.after);
      }
      // Erst was auf der Platte steht, gilt als importiert. Sonst bleibt die Datei ungemerkt, und der nächste Import bietet sie wieder an (steht der Text dann doch da, lässt er sie aus).
      if (reverting || !(await changeOnDisk(h.ports.notes, target.path, target.existing ? target.before : "", target.after))) { stayOpen(target.sources, "unconfirmed"); continue; }
      if (target.existing) out.appended++;
      else out.created++;
    } catch {
      out.errors++;
      stayOpen(target.sources, "failed");
      continue;
    }
    const written = files.filter((f) => target.sources.includes(f.source));
    for (const file of written) moves.push([file.docKey, target.path]);
    const gaps = written.flatMap((f) => gapsOf(results.get(f.docKey), target.existing));
    if (gaps.length > 0) out.spaced = [...(out.spaced ?? []), ...gaps];
    // Erst nach dem Schreiben, je Notiz: ein Abbruch danach lässt keine geschriebene Datei ungemerkt.
    try {
      const at = Date.now();
      const id = run.id;
      const ledger = h.imports.all().find((p) => p.name === profile.name)?.imported ?? [];
      await h.imports.store(profile.name, [...ledger, ...written.map((f): ImportedEntry => ({ content: f.bytes, path: ledgerKey(f.source), target: ledgerKey(target.path), at, run: id }))]);
    } catch {
      out.unremembered += written.length;
    }
  }

  if (left.size === 0) {
    await run.discard().catch(() => undefined);
    return out;
  }
  out.runId = run.id;
  out.protocol = protocol;
  try {
    await run.finish(left);
  } catch {
    out.snapshotIncomplete = true;
  }
  const table = h.memory.table();
  if (table !== null && carryKeepHere(table, moves, newIdOf(h)) !== table) {
    if ((await h.persist((current) => carryKeepHere(current, moves, newIdOf(h)))) !== undefined) out.errors++;
  }
  h.changed();
  return out;
}

/** Nach dem Zurückholen: die vom Import angelegten Ordner, die jetzt leer sind. `folders` kommt tiefste zuerst. Das Protokoll entsteht vor dem Schreiben und nennt die geplanten Ordner; weggeräumt wird nur,
 *  worin eine zurückgeholte Datei lag, denn ein nie beschriebener Ordner kann inzwischen der eigene des Nutzers sein. */
export async function removeImportFolders(ports: Pick<ImportPorts, "removeIfEmpty">, folders: readonly string[], restored: readonly string[]): Promise<void> {
  for (const folder of folders) if (restored.some((p) => p.startsWith(`${folder}/`))) await ports.removeIfEmpty(folder);
}

/** Nach dem Zurückholen eines Laufs: seine Einträge fallen weg, soweit die Ziel-Datei zurückgeholt wurde oder nicht mehr da ist. */
export async function forgetRestored(memory: ImportMemory, exists: (path: string) => Promise<boolean>, files: readonly string[], run: string, restored: readonly string[]): Promise<void> {
  const here = new Map(files.map((p): [string, string] => [ledgerKey(p), p]));
  const back = new Set(restored.map(ledgerKey));
  for (const profile of memory.all()) {
    const gone = new Set<string>();
    for (const e of profile.imported) {
      if (e.run !== run) continue;
      const path = here.get(e.target);
      if (back.has(e.target) || path === undefined || !(await exists(path))) gone.add(e.target);
    }
    if (gone.size > 0) await memory.store(profile.name, releaseImported(profile.imported, run, (t) => gone.has(t)));
  }
}
