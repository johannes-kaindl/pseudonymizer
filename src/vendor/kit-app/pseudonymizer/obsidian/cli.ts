// vendored from obsidian-kit@0.145.0, src/apps/pseudonymizer/obsidian/cli.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// The plugin's actions at the Obsidian CLI (`pseudonymizer:<name>`), under the contract of the kit (`cli-actions`).
// The plain text the plugin protects counts as a secret: no parameter carries it, and no answer, error or status holds a value
// from a note or from the table, a placeholder, a mapping between the two or a key. Nothing of a caught exception leaves, because
// its text could carry plain text.
// No action may answer something that depends on the protected table for content the caller chose (match yes or no, counts): that
// would let a caller test guessed values. This is why there is no preview of "Pseudonymize this note" here.
// The answers are English and do not go through the plugin's i18n.
import type { TFile } from "obsidian";
import { savedCode, type DevicesModel } from "../core/devices-view";
import type { PseudonymizerSettings } from "../core/settings";
import type { CliAction, CliCall } from "../../../kit-obsidian/cli-actions";
import { CliActionError, cliStateText, type CliOutcome } from "../../../kit/cli-contract";
import { readNoteText } from "../../../kit/note-edit";
import { PSEUDONYMIZER_API_VERSION } from "../../../kit/pseudonymizer-source";
import type { NoteHost } from "./note-actions";

/** What the actions need from the plugin. */
export interface CliHost {
  /** The ports the note commands read through (open editor first). */
  notes: Pick<NoteHost, "ports">;
  /** The function of the plugin API. It judges the form of the text alone and reads no table. */
  containsPlaceholder(text: string): boolean;
}

export interface CliStateInput {
  devices: DevicesModel;
  settings: PseudonymizerSettings;
  showPlaintext: boolean;
  /** Number of entries of the open table; `null` while there is none. */
  entries: number | null;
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
  return () => {
    try {
      return cliState(read());
    } catch {
      throw new CliActionError("failed", "the state of the plugin could not be read", "Reload the plugin in Obsidian.");
    }
  };
}

function targetNote(call: CliCall): TFile {
  if (call.target?.kind !== "file") throw new CliActionError("usage", "this action needs one note", "Give path= or file=.");
  if (call.target.file.extension !== "md") throw new CliActionError("usage", "the target is not a Markdown note", "Give a note (.md).");
  return call.target.file;
}

/** Whatever else is thrown below an action is replaced as a whole: its message could carry text of the note. */
async function withoutLeaks(run: () => Promise<CliOutcome>): Promise<CliOutcome> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof CliActionError) throw e;
    throw new CliActionError("failed", "the note could not be read", "Open it in Obsidian.");
  }
}

async function containsPlaceholder(host: CliHost, call: CliCall): Promise<CliOutcome> {
  const file = targetNote(call);
  const found = host.containsPlaceholder(await readNoteText(host.notes.ports(), file.path));
  return {
    summary: found ? `${file.path} contains at least one placeholder.` : `${file.path} contains no placeholder.`,
    effect: "none",
    data: { note: file.path, contains_placeholder: found },
  };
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
  ];
}
