// vendored from obsidian-kit@0.164.4, src/apps/pseudonymizer/obsidian/note-actions-ui.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { parseYaml } from "obsidian";
import type { App } from "obsidian";
import { filterPersons, type PersonOption } from "../core/forget-plan";
import type { CandidateKind } from "../core/transform";
import { t } from "../../../kit/i18n";
import { askChoice } from "../../../kit-obsidian/choice-modal";
import { pickItem } from "../../../kit-obsidian/pick-note";
import { mainMarkdownView } from "../../../kit-obsidian/main-markdown-view";
import { obsidianWritePorts } from "../../../kit-obsidian/write-ports";
import { noticeNotify, type NoteHost, type NoteUi, type OwnerPick, type SelectionInfo } from "./note-actions";

/** Fenster und Editor für „Auswahl pseudonymisieren“ und „Diese Notiz pseudonymisieren“. Der Klartext steht nur in diesen Fenstern, solange sie offen sind. */

const KINDS: readonly CandidateKind[] = ["person", "organisation", "mail", "phone", "address", "iban", "number"];

/** Ein Eintrag der Wahl: „neu“ (Beschriftung nach der Art) oder ein vorhandener. */
type OwnerRow = { kind: "new"; label: string } | { kind: "entry"; option: PersonOption };

const NEW_KEY: Record<CandidateKind, string> = {
  person: "modal.selection.owner.newPerson",
  organisation: "modal.selection.owner.newOrganisation",
  mail: "modal.selection.owner.nobody",
  phone: "modal.selection.owner.nobody",
  address: "modal.selection.owner.nobody",
  iban: "modal.selection.owner.nobody",
  number: "modal.selection.owner.nobody",
};

/** Die Wahl „Gehört zu“: die erste Zeile ist immer „neu“, danach die vorhandenen Einträge, gefiltert nach dem Suchtext (eigener Filter, deshalb `items` als Funktion). */
async function pickOwner(app: App, kind: CandidateKind, options: readonly PersonOption[]): Promise<OwnerPick | null> {
  const row = await pickItem<OwnerRow>(app, {
    items: (query) => [{ kind: "new", label: t(NEW_KEY[kind]) }, ...filterPersons(options, query).map((option): OwnerRow => ({ kind: "entry", option }))],
    itemText: (r) => (r.kind === "new" ? r.label : r.option.label),
    detail: (r) => (r.kind === "new" ? undefined : t("modal.selection.owner.values", r.option.values.length)),
    placeholder: t("modal.selection.owner.placeholder"),
    emptyText: t("modal.selection.owner.empty"),
    instructions: [{ command: "↵", purpose: t("modal.selection.owner.select") }],
  });
  if (row === null) return null;
  return row.kind === "new" ? { kind: "new" } : { kind: "entry", id: row.option.id };
}

export function createNoteUi(app: App): NoteUi {
  return {
    chooseKind: () => askChoice<CandidateKind>(app, {
      title: t("modal.selection.title"),
      message: t("modal.selection.message"),
      options: KINDS.map((k, i) => ({ value: k, label: t(`modal.review.kind.${k}`), ...(i === 0 ? { cta: true } : {}) })),
      cancelLabel: t("modal.cancel"),
    }),
    chooseOwner: (kind, options) => pickOwner(app, kind, options),
    notify: noticeNotify,
  };
}

/** Die Auswahl im aktiven Editor (Quelltext oder Live Preview); in der Lesesicht oder ohne Editor `null`. Die Spanne zählt Zeichen im Text des Editors, wie `editAtomic` ihn liest. */
export function activeSelection(app: App): SelectionInfo | null {
  const main = mainMarkdownView(app);
  const editor = main?.editor;
  if (main === null || editor === null || editor === undefined) return null;
  const text = editor.getSelection();
  if (text === "") return null;
  const from = editor.posToOffset(editor.getCursor("from"));
  return { path: main.file.path, from, to: from + text.length, text };
}

/** Die aktive Markdown-Notiz. */
export function activeNote(app: App): { path: string; name: string } | null {
  const file = app.workspace.getActiveFile();
  return file !== null && file.extension === "md" ? { path: file.path, name: file.basename } : null;
}

/** Die Ports für `NoteHost` aus der Obsidian-Schicht (Fenster, Editor, Schreib-Ports des Kits). */
export function noteHostPorts(app: App): Pick<NoteHost, "ports" | "selection" | "activeNote" | "parseYaml" | "ui"> {
  return {
    ports: () => obsidianWritePorts(app),
    selection: () => activeSelection(app),
    activeNote: () => activeNote(app),
    parseYaml: (yaml) => parseYaml(yaml) as unknown,
    ui: createNoteUi(app),
  };
}
