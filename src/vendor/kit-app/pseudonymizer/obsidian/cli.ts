// vendored from obsidian-kit@0.172.0, src/apps/pseudonymizer/obsidian/cli.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// The plugin's actions at the Obsidian CLI (`pseudonymizer:<name>`), under the contract of the kit (`cli-actions`).
// The plain text the plugin protects counts as a secret: no parameter carries it, and no answer, error or status holds a value
// from a note or from the table, a placeholder, a mapping between the two or a key. Nothing of a caught exception leaves, because
// its text could carry plain text.
// No action may answer something that depends on the protected table for content the caller chose (match yes or no, counts): that
// would let a caller test guessed values. This is why there is no preview of "Pseudonymize this note" here.
// The answers are English and do not go through the plugin's i18n.
import { savedCode, type DevicesModel } from "../core/devices-view";
import { importProfileProblems, type ImportProfile, type PseudonymizerSettings } from "../core/settings";
import { cliTargetNote, type CliAction, type CliCall } from "../../../kit-obsidian/cli-actions";
import { CliActionError, cliSealed, cliSealedSync, cliStateText, type CliOutcome } from "../../../kit/cli-contract";
import { readNoteText } from "../../../kit/note-edit";
import { selectSources, type SourceRules } from "../core/batch-source";
import { identifierSpots, ID_DETECTORS } from "../core/identifiers";
import { EMPTY_FILE_FILTER, type FileCandidate } from "../../../kit/file-filter";
import { findPlaceholders } from "../../../kit/placeholder";
import { PSEUDONYMIZER_API_VERSION } from "../../../kit/pseudonymizer-source";
import { collectImport, previewImport, type ImportHost } from "./import-run";
import type { NoteHost } from "./note-actions";

/** What the actions need from the plugin. */
export interface CliHost {
  /** The ports the note commands read through (open editor first). */
  notes: Pick<NoteHost, "ports">;
  /** The function of the plugin API. It judges the form of the text alone and reads no table. */
  containsPlaceholder(text: string): boolean;
  /** Import reads outside the vault: desktop only. */
  desktop(): boolean;
  profiles(): readonly ImportProfile[];
  importHost(): ImportHost;
  /** A run or an import is under way (its windows included). */
  busy(): boolean;
  /** The files of the vault and what no run touches. */
  idSources(): { files: readonly FileCandidate[]; rules: SourceRules };
  /** Tells the user in Obsidian that an import waits for review. */
  announceImport(profile: string): void;
}

export interface CliStateInput {
  devices: DevicesModel;
  settings: PseudonymizerSettings;
  showPlaintext: boolean;
  /** Number of entries of the open table; `null` while there is none. */
  entries: number | null;
}

/** The vault folders each import profile writes to (where `import` would write once reviewed in the app). */
function importTargets(s: PseudonymizerSettings): string {
  const places = s.importProfiles.map((p) => `${p.name}: ${(p.rule === "new" ? [p.targetFolder] : [...p.searchFolders, p.fallbackFolder]).filter((f) => f !== "").join(" + ") || "not set"}`);
  return places.length === 0 ? "none" : cliStateText(places.join("; "));
}

/** What `pseudonymizer:status` shows: states, switches, settings and counts. No device names or ids, no values, no key. */
export function cliState(i: CliStateInput): Record<string, unknown> {
  const { devices: d, settings: s } = i;
  const ready = d.state === "ready";
  return {
    table_state: d.state,
    lock_reason: d.reason ?? "none",
    show_plaintext: i.showPlaintext,
    table_folder: cliStateText(s.folder),
    copy_mode: s.copyMode,
    status_bar: s.showStatusBar,
    rule_patterns: s.rules.patterns,
    rule_salutation: s.rules.salutation,
    rule_signature: s.rules.signature,
    rule_header_lines: s.rules["header-lines"],
    rule_postal_address: s.rules["postal-address"],
    import_targets: importTargets(s),
    api_version: PSEUDONYMIZER_API_VERSION,
    device_files: d.rows.length + d.stray.length,
    device_files_read: d.rows.filter((r) => r.status === "read").length,
    device_file_problems: d.rows.filter((r) => r.status === "problem").length + d.stray.length,
    ...(d.stand === null || !ready ? {} : { key_stand: d.stand }),
    ...(ready ? { saved_code: savedCode(d) } : {}),
    ...(ready && i.entries !== null ? { entries: i.entries } : {}),
  };
}

/** The state callback of the status command. Whatever reading or building the state throws is replaced as a whole, as in the actions:
 *  the kit would answer with the message, and that message could carry plain text. */
export function cliStateWithoutLeaks(read: () => CliStateInput): () => Record<string, unknown> {
  return () => cliSealedSync(() => cliState(read()), "the state of the plugin could not be read", "Reload the plugin in Obsidian.");
}

/** Whatever else is thrown below an action is replaced as a whole: its message could carry text of the note. */
async function withoutLeaks(run: () => Promise<CliOutcome>): Promise<CliOutcome> {
  return cliSealed(run, "the note could not be read", "Open it in Obsidian.");
}

/** As {@link withoutLeaks}, for the import: an error could name a source file. */
async function importSealed(run: () => Promise<CliOutcome>): Promise<CliOutcome> {
  return cliSealed(run, "the import could not be prepared", "Start it in Obsidian.");
}

async function containsPlaceholder(host: CliHost, call: CliCall): Promise<CliOutcome> {
  const file = cliTargetNote(call);
  const found = host.containsPlaceholder(await readNoteText(host.notes.ports(), file.path));
  return {
    summary: found ? `${file.path} contains at least one placeholder.` : `${file.path} contains no placeholder.`,
    effect: "none",
    data: { note: file.path, contains_placeholder: found },
  };
}

/** Nine or more digits, with the usual separators between them. */
const LONG_DIGITS = /\d(?:[\s._/()+-]*\d){8}/;

/** Counts identification numbers that stand as plain text. Reads the notes and no table; the answer holds paths and counts. */
async function checkIds(host: CliHost): Promise<CliOutcome> {
  const { files, rules } = host.idSources();
  const notes: { path: string; count: number }[] = [];
  let checked = 0;
  let unreadable = 0;
  let withheld = 0;
  for (const path of selectSources(files, EMPTY_FILE_FILTER, rules).paths) {
    let count: number;
    try {
      const ports = host.notes.ports();
      count = identifierSpots(await readNoteText(ports, path)).length;
      // An open note whose last save failed shows the placeholder while the file still holds the number: the larger count is the honest one.
      if (ports.editorFor(path) !== null) count = Math.max(count, identifierSpots(await ports.vault.read(path)).length);
    } catch {
      unreadable++;
      continue;
    }
    checked++;
    if (count === 0) continue;
    // A path can itself carry a number or a placeholder: it is not repeated. The path is read raw (a backtick or a link form protects nothing in a file name),
    // and any run of nine or more digits counts as a number, separators ignored: rather withhold a date-named path than repeat a number.
    const loose = path.replace(/[_/]|\.md$/gi, " ");
    const clean = Object.values(ID_DETECTORS).every((detect) => detect(path).length === 0 && detect(loose).length === 0) && !LONG_DIGITS.test(path) && findPlaceholders(path).length === 0;
    if (!clean) withheld++;
    notes.push({ path: clean ? path : `(path withheld ${String(withheld)})`, count });
  }
  const total = notes.reduce((sum, n) => sum + n.count, 0);
  return {
    summary: `${String(total)} identification number(s) in plain text in ${String(notes.length)} note(s); ${String(checked)} note(s) checked, ${String(unreadable)} unreadable.`,
    details: notes.map((n) => `${n.path}: ${String(n.count)}`),
    effect: "none",
    data: { total, notes, notes_checked: checked, notes_unreadable: unreadable },
  };
}

/** Reads the files and computes the preview, and answers with neither: whatever the preview holds depends on the protected table for
 *  content the caller can choose (the files of the source folder), and it holds plain text. */
async function previewOfImport(host: CliHost, call: CliCall): Promise<CliOutcome> {
  const name = call.values["profile"];
  if (name === undefined || name === "") throw new CliActionError("usage", "this action needs an import profile", "Give profile=<name>.");
  if (!host.desktop()) throw new CliActionError("refused", "importing works only on a computer");
  const profile = host.profiles().find((p) => p.name.toLowerCase() === name.toLowerCase());
  if (profile === undefined) throw new CliActionError("not-found", "there is no import profile of this name", "The status command lists the profiles under import_targets.");
  if (host.busy()) throw new CliActionError("refused", "a run is already under way");
  const h = host.importHost();
  if (importProfileProblems(profile, h.sources().tableFolder).length > 0) throw new CliActionError("refused", "the import profile is incomplete", "Complete it in the settings.");
  const collected = await collectImport(h, profile);
  if (collected.kind === "no-table") throw new CliActionError("refused", collected.reason === "locked" ? "the table is locked" : "there is no table yet", "Unlock or set it up in Obsidian.");
  if (collected.kind === "source-error") throw new CliActionError("refused", `the source folder cannot be imported (${collected.reason})`, "Check the profile in the settings.");
  if (collected.kind === "cancelled") throw new CliActionError("failed", "the import was cancelled");
  const places = (profile.rule === "new" ? [profile.targetFolder] : [...profile.searchFolders, profile.fallbackFolder]).filter((f) => f !== "");
  if (collected.scan.files.length === 0) return { summary: "No file of the source folder can be imported with this profile.", effect: "unchanged" };
  const preview = await previewImport(h, collected.scan);
  if (preview.stopped !== undefined) throw new CliActionError("refused", `the preview was stopped (${preview.stopped})`);
  // A dry run shows what would happen and has no effect in the app either.
  if (call.dryRun !== true) host.announceImport(profile.name);
  return { summary: "The import waits for review in Obsidian.", effect: "changed", paths: places };
}

/** The actions of this plugin. */
export function pseudonymizerCliActions(host: CliHost): CliAction[] {
  return [
    {
      name: "contains-placeholder",
      description: "Say whether a note holds text in the form of a placeholder, anywhere in it. Reads no table and shows no placeholder.",
      writes: false,
      scope: ["path", "file"],
      run: (call) => withoutLeaks(() => containsPlaceholder(host, call)),
    },
    {
      name: "check-ids",
      description: "List the notes that hold an identification number (IBAN, German tax ID, pension insurance number with a valid check digit) as plain text, with the number of places per note. Reads no table and shows no value and no placeholder.",
      writes: false,
      run: () => withoutLeaks(() => checkIds(host)),
    },
    {
      name: "import",
      description: "Read the files of an import profile and prepare the import. The app promises a review before it writes, so the CLI never writes: a real run answers needs-review and shows a notice in Obsidian, where the user opens the review. The answer holds no file name, no text and no count.",
      writes: true,
      dryRun: true,
      review: true,
      writesTo: { description: "the vault folders of the import profile", state: "import_targets" },
      params: [
        { name: "profile", value: "<name>", description: "Name of the import profile (required)." },
        { name: "review", description: "Accepted and without effect: an import is always reviewed in the app." },
      ],
      preview: (call) => importSealed(() => previewOfImport(host, call)),
      run: (call) => importSealed(() => previewOfImport(host, call)),
    },
  ];
}
