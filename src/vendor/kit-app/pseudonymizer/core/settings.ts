// vendored from obsidian-kit@0.164.4, src/apps/pseudonymizer/core/settings.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { sanitizeChoice, type EndpointChoice } from "../../../kit/endpoint-source";
import { DEFAULT_REQUEST_SETTINGS, sanitizeRequestSettings, type RequestSettings } from "../../../kit/sampling-profiles";
import { readImportLedger, type ImportedEntry } from "../../../kit/import-ledger";
import { isFrontmatterKeyName } from "../../../kit/frontmatter-patch";
import { isRecord } from "../../../kit/is-record";
import { oneOf, validateSettings } from "../../../kit/settings_schema";
import { visibleVaultFile, visibleVaultPath } from "../../../kit/visible-path";

export type CopyMode = "placeholder" | "as-shown";
export type RuleGroup = "patterns" | "salutation" | "signature" | "header-lines" | "postal-address";

export type ImportRule = "new" | "append";

/** Ein Import-Profil (Spec pseudonymisierung-im-stapel §6): welche Dateien eines Ordners außerhalb des Vaults wohin kommen. Die Vault-Ordner sind relativ zum Vault, `sourceFolder` ist absolut. */
export interface ImportProfile {
  /** Eindeutig (ohne Groß-/Kleinschreibung); so nennt es die CLI (`profile=<name>`). */
  name: string;
  sourceFolder: string;
  /** Dateimuster auf den Dateinamen (`*.md`, `*Zusammenfassung*.md`), Kit `globMatch`, ohne Groß-/Kleinschreibung. */
  pattern: string;
  /** Ordner für neue Notizen (Regel `new` und die Begleitdateien von `linkPattern`). */
  targetFolder: string;
  rule: ImportRule;
  // Ab hier nur für `append`.
  /** Ordner, in denen die Ziel-Notiz gesucht wird (samt Unterordnern). */
  searchFolders: string[];
  /** Frontmatter-Feld mit dem Datum (Quelle und Ziel). */
  dateField: string;
  /** Frontmatter-Feld der Ziel-Notiz mit der Uhrzeit; fehlt es, gilt die Uhrzeit im Dateinamen. */
  timeField: string;
  windowMinutes: number;
  /** Überschrift, an deren Ende der Text kommt; `""`: ans Ende der Notiz. */
  heading: string;
  /** Listenfeld, in das die Links auf die Begleitdateien kommen. */
  listField: string;
  /** Dateimuster der Begleitdateien (etwa das Transkript): sie werden eigene Notizen und in der Ziel-Notiz der Datei mit gleichem Termin verlinkt; `""`: keine. */
  linkPattern: string;
  /** Vault-Notiz als Vorlage für die neue Notiz ohne Ziel; `""`: ohne Vorlage. */
  template: string;
  /** Ordner der neuen Notiz ohne Ziel. */
  fallbackFolder: string;
  /** Gemerkte Importe (nur Hashes, Kit `import-ledger`): was darin steht, kommt nicht noch einmal hinein. */
  imported: ImportedEntry[];
  /** Freigegebene Einträge (zurückgeholt oder vergessen): ein Stand von einem anderen Gerät bringt sie nicht wieder. Fehlt, solange nichts freigegeben ist. */
  released?: ReleasedEntry[];
}

export interface ReleasedEntry { run: string; target: string }

const releasedKey = (e: ReleasedEntry): string => `${e.run}\n${e.target}`;

const readReleased = (raw: unknown): ReleasedEntry[] =>
  (Array.isArray(raw) ? raw : []).flatMap((x): ReleasedEntry[] => (isRecord(x) && typeof x.run === "string" && typeof x.target === "string" ? [{ run: x.run, target: x.target }] : []));

/** Das Profil mit dem Register `next`; was dabei wegfällt, wird als freigegeben gemerkt. */
export function withImported(profile: ImportProfile, next: ImportedEntry[]): ImportProfile {
  const kept = new Set(next.map(releasedKey));
  const released = new Map([...(profile.released ?? []), ...profile.imported.filter((e) => !kept.has(releasedKey(e)))].map((e) => [releasedKey(e), { run: e.run, target: e.target }]));
  return { ...profile, imported: next, ...(released.size === 0 ? {} : { released: [...released.values()] }) };
}

/** Vereinigt das Register eines Profils von außen (`theirs`) mit dem eigenen: Einträge beider Seiten, ohne die auf einer Seite freigegebenen. */
export function mergeImported(theirs: ImportProfile, own: ImportProfile): ImportProfile {
  const released = new Map([...(theirs.released ?? []), ...(own.released ?? [])].map((e) => [releasedKey(e), e]));
  const entryKey = (e: ImportedEntry): string => [e.content, e.path, e.target, e.run].join("\n");
  const all = new Map([...theirs.imported, ...own.imported].map((e) => [entryKey(e), e]));
  return { ...theirs, imported: [...all.values()].filter((e) => !released.has(releasedKey(e))), ...(released.size === 0 ? {} : { released: [...released.values()] }) };
}

export function newImportProfile(name: string): ImportProfile {
  return {
    name, sourceFolder: "", pattern: "*.md", targetFolder: "", rule: "new", searchFolders: [], dateField: "date", timeField: "", windowMinutes: 30,
    heading: "", listField: "source", linkPattern: "", template: "", fallbackFolder: "", imported: [],
  };
}

/** Alles, was in `data.json` steht. Nie ein Name, ein Wert oder ein Platzhalter-Klartext (Spec 8.2, 11.3);
 *  die Sprache der Platzhalter steht in der Gerätedatei, der Ausnahmekatalog in der Tabelle. */
export interface PseudonymizerSettings {
  folder: string;
  copyMode: CopyMode;
  /** Eintrag in der Statusleiste (Einstellungs-Angleichung D3: vorher `statusBar`; die Übernahme macht `adoptRenamedKey` beim Laden in `app.ts`). */
  showStatusBar: boolean;
  rules: Record<RuleGroup, boolean>;
  /** „Kennnummern ohne Rückfrage ersetzen“: IBAN, Steuer-ID und Rentenversicherungsnummer mit gültiger Prüfziffer brauchen kein Prüffenster (Vorgabe aus: das Prüffenster fragt wie bisher). */
  replaceIds: boolean;
  /** „Auslassen“: Ordner, die kein Lauf über Ordner oder Vault anfasst (relativ zum Vault). */
  omitFolders: string[];
  importProfiles: ImportProfile[];
  /** Die Muster-Datei (JSON, relativ zum Vault); `""`: keine eigenen Muster. */
  patternFile: string;
  /** Ordner-, Vault-Lauf und Import lassen ein lokales Modell nach unbekannten Namen suchen (Vorgabe aus). */
  modelCheck: boolean;
  /** Endpunkt und Modell der Modell-Prüfung (llm-endpoint-manager). */
  modelChoice: EndpointChoice;
  /** Überschreibungen der Sampling-Werte (`sampling-profiles`). */
  modelRequest: RequestSettings;
  /** Vault-Salz der Schlüsselbund-Kennung (Kit `ensureVaultSalt`, kein Geheimnis); `""`, solange noch kein Schlüssel darunter liegt. */
  vaultSalt: string;
}

export const RULE_GROUPS: readonly RuleGroup[] = ["patterns", "salutation", "signature", "header-lines", "postal-address"];

export const DEFAULT_SETTINGS: PseudonymizerSettings = {
  folder: "_pseudonymizer",
  copyMode: "placeholder",
  showStatusBar: true,
  rules: { patterns: true, salutation: true, signature: true, "header-lines": true, "postal-address": true },
  replaceIds: false,
  omitFolders: [],
  importProfiles: [],
  patternFile: "",
  vaultSalt: "",
  modelCheck: false,
  modelChoice: {},
  modelRequest: DEFAULT_REQUEST_SETTINGS,
};

const isAbsolutePath = (p: string): boolean => p.startsWith("/") || /^[A-Za-z]:[\\/]/.test(p) || p.startsWith("\\\\");
const isFilePattern = (p: string): boolean => p !== "" && !/[\\/]/.test(p);
const str = (x: unknown, d: string): string => (typeof x === "string" ? x.trim() : d);
const vaultFolder = (x: unknown): string => (typeof x === "string" ? (visibleVaultPath(x) ?? "") : "");

/** Was einem gespeicherten Profil ohne diese Felder gilt: die früheren Vorgaben, damit sich ein bestehendes Profil nicht still ändert (neue Profile: `newImportProfile`). */
const STORED_FALLBACK = { dateField: "datum", timeField: "termin_start", heading: "Zusammenfassung" };

/** Profile Feld für Feld; ein Eintrag ohne Namen oder mit einem schon vergebenen fällt weg. Ein unvollständiges Profil bleibt (die Oberfläche bearbeitet es), `importProfileProblems` sagt, was fehlt. */
function loadProfiles(raw: unknown): ImportProfile[] {
  const out: ImportProfile[] = [];
  for (const r of Array.isArray(raw) ? raw : []) {
    if (!isRecord(r)) continue;
    const name = str(r.name, "");
    if (name === "" || out.some((p) => p.name.toLowerCase() === name.toLowerCase())) continue;
    const d = newImportProfile(name);
    const minutes = r.windowMinutes;
    out.push({
      name,
      sourceFolder: str(r.sourceFolder, ""),
      pattern: str(r.pattern, d.pattern),
      targetFolder: vaultFolder(r.targetFolder),
      rule: r.rule === "append" ? "append" : "new",
      searchFolders: Array.isArray(r.searchFolders) ? r.searchFolders.flatMap((f) => { const c = vaultFolder(f); return c === "" ? [] : [c]; }) : [],
      dateField: str(r.dateField, STORED_FALLBACK.dateField),
      timeField: str(r.timeField, STORED_FALLBACK.timeField),
      windowMinutes: typeof minutes === "number" && Number.isInteger(minutes) && minutes >= 0 && minutes <= 720 ? minutes : d.windowMinutes,
      heading: str(r.heading, STORED_FALLBACK.heading),
      listField: str(r.listField, d.listField),
      linkPattern: str(r.linkPattern, ""),
      template: vaultFolder(r.template),
      fallbackFolder: vaultFolder(r.fallbackFolder),
      imported: readImportLedger(r.imported),
      ...(readReleased(r.released).length === 0 ? {} : { released: readReleased(r.released) }),
    });
  }
  return out;
}

export type ProfileProblem =
  | "source-folder" | "pattern" | "target-folder" | "search-folders" | "date-field" | "heading" | "list-field" | "link-pattern" | "template" | "fallback-folder";

/** Was an einem Profil fehlt oder nicht gilt; leer: es kann laufen. Ob der Quellordner existiert und außerhalb des Vaults liegt, prüft erst der Lauf. */
export function importProfileProblems(p: ImportProfile, tableFolder: string): ProfileProblem[] {
  const out: ProfileProblem[] = [];
  const bad = (folder: string): boolean => {
    const checked = visibleVaultPath(folder);
    return checked === null || checked === tableFolder || checked.startsWith(`${tableFolder}/`);
  };
  if (!isAbsolutePath(p.sourceFolder)) out.push("source-folder");
  if (!isFilePattern(p.pattern)) out.push("pattern");
  // Ohne Begleitdateien braucht die Regel `append` keinen Zielordner.
  if ((p.rule === "new" || p.linkPattern !== "") && bad(p.targetFolder)) out.push("target-folder");
  if (p.rule === "new") return out;
  if (p.searchFolders.length === 0 || p.searchFolders.some(bad)) out.push("search-folders");
  if (!isFrontmatterKeyName(p.dateField)) out.push("date-field");
  if ((p.heading !== "" && p.heading.replace(/^#+/, "").trim() === "") || /[\r\n]/.test(p.heading)) out.push("heading");
  if (p.linkPattern !== "" && !isFrontmatterKeyName(p.listField)) out.push("list-field");
  if (p.linkPattern !== "" && !isFilePattern(p.linkPattern)) out.push("link-pattern");
  if (p.template !== "" && (bad(p.template) || !/\.md$/i.test(p.template))) out.push("template");
  if (bad(p.fallbackFolder)) out.push("fallback-folder");
  return out;
}

/** Liest gespeicherte Einstellungen Feld für Feld (code-kit `validateSettings`, geschlossene Welt); ungültige Werte fallen einzeln auf die Vorgabe zurück, unbekannte Schlüssel fallen weg.
 *  Eigene Prüfer haben die Felder, die ein Pfad, eine Liste oder das Salz sind. */
export function loadSettings(raw: unknown): PseudonymizerSettings {
  return validateSettings<PseudonymizerSettings>(DEFAULT_SETTINGS, raw, {
    folder: (v, fallback) => (typeof v === "string" ? (visibleVaultPath(v) ?? fallback) : fallback),
    copyMode: oneOf(["placeholder", "as-shown"]),
    rules: (v, fallback) => validateSettings(fallback, v),
    omitFolders: (v) => (Array.isArray(v) ? v.flatMap((f) => (typeof f === "string" ? (visibleVaultPath(f) ?? []) : [])) : []),
    importProfiles: (v) => loadProfiles(v),
    patternFile: (v) => (typeof v === "string" ? (visibleVaultFile(v, ".json") ?? "") : ""),
    modelChoice: (v) => sanitizeChoice(v),
    modelRequest: (v) => sanitizeRequestSettings(v).settings,
    vaultSalt: (v) => (typeof v === "string" && /^[0-9a-f]{32}$/.test(v) ? v : ""),
  });
}

/** Setzt den Ordner der Tabelle, wenn er nach den Regeln gültig ist; sonst `{ error: "folder" }`. */
export function withFolder(s: PseudonymizerSettings, input: string): PseudonymizerSettings | { error: "folder" } {
  const folder = visibleVaultPath(input);
  return folder === null ? { error: "folder" } : { ...s, rules: { ...s.rules }, folder };
}
