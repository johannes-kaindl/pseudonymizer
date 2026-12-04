// The plugin's actions at the Obsidian CLI (`pseudonymizer:<name>`), under the contract of the kit (`cli-actions`).
// The plain text the plugin protects counts as a secret: no parameter carries it, and no answer, error or status holds a value
// from a note or from the table, a placeholder, a mapping between the two or a key. Answers are counts, switches and the path the
// caller named. Nothing of a caught exception leaves, because its text could carry plain text.
// The app promises that new findings are decided by a person before anything is written, so `pseudonymize-note` is a preview only.
// Each action translates parameters into the call the surface makes: reading and splitting a note is `note-actions.ts`, planning
// is the engine. The answers are English and do not go through the plugin's i18n.
import type { TFile } from "obsidian";
import { savedCode, type DevicesModel } from "../core/devices-view";
import type { PluginState } from "../core/status";
import type { PseudonymizerSettings } from "../core/settings";
import { uniqueCandidates } from "../core/transform";
import type { CliAction, CliCall } from "../vendor/kit-obsidian/cli-actions";
import { CliActionError, cliStateText, type CliOutcome } from "../vendor/kit/cli-contract";
import { readNoteText } from "../vendor/kit/note-edit";
import { PSEUDONYMIZER_API_VERSION, type ApiError, type TransformRequest } from "../vendor/kit/pseudonymizer-source";
import type { Planned } from "./engine";
import { noteRequest, readSplitNote, type NoteHost } from "./note-actions";

/** What the actions need from the plugin. */
export interface CliHost {
  /** The ports and the YAML reader the note commands use. */
  notes: Pick<NoteHost, "ports" | "parseYaml">;
  tableState(): PluginState;
  /** The function of the plugin API. */
  containsPlaceholder(text: string): boolean;
  /** The plan the engine's `transform` starts with; it neither asks nor writes. */
  plan(req: TransformRequest): Planned | ApiError;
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
    status_bar: s.statusBar,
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

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

function targetNote(call: CliCall): TFile {
  if (call.target?.kind !== "file") throw new CliActionError("usage", "this action needs one note", "Give path= or file=.");
  if (call.target.file.extension !== "md") throw new CliActionError("usage", "the target is not a Markdown note", "Give a note (.md).");
  return call.target.file;
}

/** Whatever else is thrown below an action is replaced as a whole: its message could carry text of the note or of the table. */
async function withoutLeaks(run: () => Promise<CliOutcome>): Promise<CliOutcome> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof CliActionError) throw e;
    throw new CliActionError("failed", "the note could not be read or looked through; nothing was written", "Open it in Obsidian.");
  }
}

function noTable(state: "locked" | "not-set-up"): CliActionError {
  return state === "locked"
    ? new CliActionError("refused", "the table is locked on this device; nothing was looked through", "pseudonymizer:status names the reason; unlock the plugin in Obsidian.")
    : new CliActionError("refused", "the table is not set up on this device; nothing was looked through", "Set the plugin up in Obsidian.");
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

/** What "Pseudonymize this note" would find, as counts. Neither the table nor the note is written. */
async function previewNote(host: CliHost, call: CliCall): Promise<CliOutcome> {
  const file = targetNote(call);
  const state = host.tableState();
  if (state !== "ready") throw noTable(state);
  const { split } = await readSplitNote(host.notes, host.notes.ports(), file.path);
  if (split.mailNote) {
    throw new CliActionError("refused", `${file.path} is a mail note of mailstone and is not touched`, "Use mailstone's own re-render.");
  }
  const skipped = split.skipped.length;
  const skippedLine = skipped === 0 ? [] : [`left out, because they cannot be read as a whole: ${skipped} text ${skipped === 1 ? "property" : "properties"}`];
  if (split.parts.length === 0) {
    throw new CliActionError("refused", `${file.path} has no text to look through${skipped === 0 ? "" : " (properties were left out)"}`);
  }
  const planned = host.plan(noteRequest({ path: file.path, name: file.basename }, split.parts, false));
  if ("error" in planned) throw noTable(planned.error === "locked" ? "locked" : "not-set-up");
  const open = uniqueCandidates(planned.plan.candidates);
  const openByKind: Record<string, number> = {};
  for (const c of open) openByKind[c.kind] = (openByKind[c.kind] ?? 0) + 1;
  const known = planned.plan.edits.filter((e) => e.placeholder !== null).length;
  const something = known > 0 || open.length > 0;
  return {
    summary: something
      ? `In ${file.path}, ${plural(known, "place")} would take an already decided placeholder and ${plural(open.length, "value")} would need a decision in the review window.`
      : `${file.path} has nothing to replace.`,
    details: [...Object.entries(openByKind).map(([kind, n]) => `to decide, ${kind}: ${n}`), ...skippedLine],
    effect: something ? "changed" : "unchanged",
    paths: something ? [file.path] : [],
    data: { note: file.path, known_places: known, open_values: open.length, open_by_kind: openByKind, skipped_properties: skipped },
  };
}

/** The actions of this plugin. */
export function pseudonymizerCliActions(host: CliHost): CliAction[] {
  return [
    {
      name: "contains-placeholder",
      description: "Say whether a note holds at least one placeholder, anywhere in its text. Needs no table and shows no placeholder.",
      writes: false,
      scope: ["path", "file"],
      run: (call) => withoutLeaks(() => containsPlaceholder(host, call)),
    },
    {
      name: "pseudonymize-note",
      description: "Preview of \"Pseudonymize this note\": count the places that already decided placeholders would replace and the values that need a decision. "
        + "The app promises that new findings are decided by a person before anything is written, so the CLI never writes the note or the table. The answer holds counts only.",
      writes: true,
      dryRun: true,
      review: true,
      scope: ["path", "file"],
      preview: (call) => withoutLeaks(() => previewNote(host, call)),
      // Never called: `review` keeps every real run at the preview.
      run: () => { throw new CliActionError("needs-review", "apply it in the review window of the app"); },
    },
  ];
}
