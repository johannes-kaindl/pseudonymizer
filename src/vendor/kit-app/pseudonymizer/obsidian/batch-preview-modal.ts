// vendored from obsidian-kit@0.172.0, src/apps/pseudonymizer/obsidian/batch-preview-modal.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Die Vorschau eines Laufs (Spec pseudonymisierung-im-stapel §4 Schritt 4): Plan-Karte mit Gruppen (Kit `plan-card`), der Pflichttext zu Klartext-Resten, je Notiz auf Wunsch der Unterschied (nur Anzeige).
// Pfade sind hier Daten für das Fenster; sie gehen in keine Meldung. Das Fenster schreibt nichts.
import { ButtonComponent, Modal, Notice } from "obsidian";
import type { App } from "obsidian";
import { t, tn } from "../../../kit/i18n";
import { diffWords, wordDiffSegments } from "../../../kit/word-diff";
import { renderPlanCard, type PlanCardGroup, type PlanCardRow } from "../../../kit-obsidian/plan-card";
import { renderRedline } from "../../../kit-obsidian/redline";
import type { Mark } from "../core/transform";
import type { OpenNote, Remaining, RunPreview } from "./batch-run";
import { placeholderNames } from "./note-actions";

/** Vorher und nachher einer Notiz (`previewNote`). */
export type NoteDiff = (path: string) => Promise<{ before: string; after: string; newName: string | null } | null>;

/** Über dieser Länge je Seite wird nicht verglichen (der Wort-Diff großer Texte friert das Fenster ein). */
const DIFF_MAX_CHARS = 200_000;

class DiffModal extends Modal {
  constructor(app: App, private readonly path: string, private readonly diff: { before: string; after: string; newName: string | null }, private readonly nameKey: string) { super(app); }

  onOpen(): void {
    this.modalEl.addClass("pseu-review-modal");
    this.titleEl.setText(this.path);
    const { before, after, newName } = this.diff;
    if (newName !== null) this.contentEl.createDiv({ cls: "pseu-note", text: t(this.nameKey, newName) });
    const box = this.contentEl.createDiv({ cls: "pseu-batch-diff" });
    if (before.length > DIFF_MAX_CHARS || after.length > DIFF_MAX_CHARS) box.setText(t("modal.preview.tooLarge"));
    else renderRedline(box, wordDiffSegments(before, after, diffWords(before, after).changes), { labels: { del: t("modal.preview.removed"), ins: t("modal.preview.added") } });
    const btns = this.contentEl.createDiv({ cls: "modal-button-container" });
    new ButtonComponent(btns).setButtonText(t("modal.preview.close")).onClick(() => { this.close(); });
  }

  onClose(): void { this.contentEl.empty(); }
}

/** Die Gruppe „Namen bleiben stehen“: Pfad und Art der Stelle, nie der Wert. */
function remainingGroup(remaining: readonly Remaining[], idsOnly = false): PlanCardGroup[] {
  if (remaining.length === 0) return [];
  return [{
    id: "remaining", open: true, label: t(idsOnly ? "modal.preview.group.remainingIds" : "modal.preview.group.remaining", remaining.length), hint: t(idsOnly ? "modal.preview.group.remainingIdsHint" : "modal.preview.group.remainingHint"),
    rows: remaining.map((r) => ({ key: `remaining:${r.path}`, label: r.path, note: t("modal.preview.place", r.places.map((p) => t(`modal.preview.place.${p}`)).join(", ")) })),
  }];
}

/** Die Gruppe „Leerzeichen dazu“: Notiz (beim Import: Quelldatei) und die Platzhalter, neben denen es steht. */
export function spacedGroup(changes: RunPreview["changes"]): PlanCardGroup[] {
  const rows = changes.flatMap((c): PlanCardRow[] => (c.spaced === undefined ? [] : [{ key: `spaced:${c.path}`, label: c.path, note: t("modal.preview.spaced", placeholderNames(c.spaced)) }]));
  return rows.length === 0 ? [] : [{ id: "spaced", open: true, label: t("modal.preview.group.spaced", rows.length), hint: t("modal.preview.group.spacedHint"), rows }];
}

/** Die Gruppe „Nicht erledigt“: welche Notiz und warum. Ein Text für den Lauf (`run`: dort kann Klartext stehen) und einer für den Import (`import`: der nächste bietet die Datei wieder an). */
function openGroup(open: readonly OpenNote[], what: "run" | "import"): PlanCardGroup[] {
  if (open.length === 0) return [];
  return [{
    id: "open", open: true, label: t(`modal.open.group.${what}`, open.length), hint: t(`modal.open.hint.${what}`),
    rows: open.map((o) => ({ key: `open:${o.path}`, label: o.path, note: t(`modal.open.reason.${o.reason}`) })),
  }];
}

/** Nach dem Lauf: welche Notizen nicht erledigt sind und wo etwas stehen geblieben ist. */
class RemainingModal extends Modal {
  constructor(app: App, private readonly title: string, private readonly heading: string, private readonly groups: PlanCardGroup[]) { super(app); }

  onOpen(): void {
    this.modalEl.addClass("pseu-review-modal");
    this.titleEl.setText(this.title);
    renderPlanCard(this.contentEl.createDiv({ cls: "pseu-review-scroll" }), { heading: this.heading, groups: this.groups }, { moreText: (rest) => t("modal.preview.more", rest) });
    const btns = this.contentEl.createDiv({ cls: "modal-button-container" });
    new ButtonComponent(btns).setButtonText(t("modal.preview.close")).onClick(() => { this.close(); });
  }

  onClose(): void { this.contentEl.empty(); }
}

export function openBatchRemaining(app: App, remaining: readonly Remaining[], idsOnly = false, open: readonly OpenNote[] = []): void {
  const groups = [...openGroup(open, "run"), ...remainingGroup(remaining, idsOnly)];
  if (open.length > 0) new RemainingModal(app, t("modal.open.title.run"), t("modal.open.group.run", open.length), groups).open();
  else new RemainingModal(app, t(idsOnly ? "modal.remaining.titleIds" : "modal.remaining.title"), t(idsOnly ? "batch.result.remainingIds" : "batch.result.remaining", remaining.length), groups).open();
}

/** Nach dem Import: welche Quelldateien nicht erledigt sind. */
export function openImportOpen(app: App, open: readonly OpenNote[]): void {
  new RemainingModal(app, t("modal.open.title.import"), t("modal.open.group.import", open.length), openGroup(open, "import")).open();
}

/** Was eine Vorschau zeigt; der Lauf über Ordner und der Import (`import-modals.ts`) teilen das Fenster. */
export interface PreviewCard {
  title: string;
  heading: string;
  reasons: string[];
  notes: string[];
  /** `showDiff(path)` öffnet den Unterschied zu einer Zeile; `choose` schließt das Fenster mit dieser Wahl (Knopf an einer Zeile). */
  groups(showDiff: (path: string) => void, choose?: (choice: PreviewChoice) => void): PlanCardGroup[];
  diff: NoteDiff;
  /** Der Name, unter dem der Unterschied steht, und wie das Fenster ihn nennt. */
  diffName(path: string): { key: string; value: string | null };
  /** Der Knopf zum Schreiben; `null`: es gibt nichts zu schreiben, nur „Schließen“. */
  write: { label: string; disabled: boolean } | null;
  /** Ein Knopf neben „Abbrechen“, der die Vorschau schließt und `"more"` meldet (der Import: „Weitere Namen markieren“); nur gesetzt, wo es ihn gibt. */
  more?: { label: string; title: string };
}

/** Was das Fenster meldet: schreiben, nichts tun, der Knopf `more` oder eine Teil-Markierung entfernen (Import). */
export type PreviewChoice = "write" | "cancel" | "more" | { removeMark: Mark };

class PreviewCardModal extends Modal {
  private done: ((choice: PreviewChoice) => void) | null;

  constructor(app: App, private readonly card: PreviewCard, done: (choice: PreviewChoice) => void) {
    super(app);
    this.done = done;
  }

  onOpen(): void {
    this.modalEl.addClass("pseu-review-modal");
    const card = this.card;
    this.titleEl.setText(card.title);
    const groups = card.groups((path) => { void this.showDiff(path); }, (choice) => { this.finish(choice); });
    renderPlanCard(this.contentEl.createDiv({ cls: "pseu-review-scroll" }), { heading: card.heading, reasons: card.reasons, notes: card.notes, groups }, { moreText: (rest) => t("modal.preview.more", rest) });

    const btns = this.contentEl.createDiv({ cls: "modal-button-container" });
    const write = card.write;
    new ButtonComponent(btns).setButtonText(write !== null ? t("modal.cancel") : t("modal.preview.close")).onClick(() => { this.finish("cancel"); });
    if (card.more !== undefined) new ButtonComponent(btns).setButtonText(card.more.label).setTooltip(card.more.title).onClick(() => { this.finish("more"); });
    if (write !== null) new ButtonComponent(btns).setCta().setButtonText(write.label).setDisabled(write.disabled).onClick(() => { this.finish("write"); });
  }

  onClose(): void {
    this.finish("cancel");
    this.contentEl.empty();
  }

  private finish(choice: PreviewChoice): void {
    if (!this.done) return;
    const cb = this.done;
    this.done = null;
    cb(choice);
    this.close();
  }

  private async showDiff(path: string): Promise<void> {
    const diff = await this.card.diff(path).catch(() => null);
    if (diff === null) { new Notice(t("modal.preview.diffGone")); return; }
    const name = this.card.diffName(path);
    new DiffModal(this.app, path, { ...diff, newName: name.value }, name.key).open();
  }
}

/** Die Wahl im Fenster. */
export function openPreviewChoice(app: App, card: PreviewCard): Promise<PreviewChoice> {
  return new Promise((resolve) => { new PreviewCardModal(app, card, resolve).open(); });
}

/** `true`: schreiben. */
export async function openPreviewCard(app: App, card: PreviewCard): Promise<boolean> {
  return (await openPreviewChoice(app, card)) === "write";
}

/** Die Zeile mit „Änderungen ansehen“. */
export function diffRow(key: string, path: string, label: string, showDiff: (path: string) => void): PlanCardRow {
  return { key, label, action: { label: t("modal.preview.diff"), ariaLabel: t("modal.preview.diffLabel", path), run: () => { showDiff(path); } } };
}

function runGroups(p: RunPreview, showDiff: (path: string) => void): PlanCardGroup[] {
  const plain = (prefix: string, paths: readonly string[]): PlanCardRow[] => paths.map((path) => ({ key: `${prefix}:${path}`, label: path }));
  const withDiff = (key: string, path: string, label: string): PlanCardRow => diffRow(key, path, label, showDiff);
  const group = (id: string, rows: PlanCardRow[], extra: { open?: boolean; separate?: boolean; hint?: string } = {}): PlanCardGroup[] =>
    (rows.length === 0 ? [] : [{ id, label: t(`modal.preview.group.${id}`, rows.length), rows, ...extra }]);
  return [
    ...group("change", p.changes.filter((c) => c.content).map((c) => withDiff(`change:${c.path}`, c.path, c.path)), { open: true }),
    ...group("rename", p.changes.filter((c) => c.newName !== null).map((c) => withDiff(`rename:${c.path}`, c.path, `${c.path} → ${c.newName ?? ""}`)), { open: true }),
    ...spacedGroup(p.changes),
    ...group("linkOnly", plain("linkOnly", p.linkOnly), { open: true, hint: t("modal.preview.group.linkOnlyHint") }),
    ...group("linkBlocked", plain("linkBlocked", p.linkBlocked), { open: true }),
    ...remainingGroup(p.remaining, p.idsOnly),
    ...group("errors", plain("errors", p.errors), { open: true }),
    ...group("waiting", plain("waiting", p.waiting), { open: true }),
    ...group("partial", plain("partial", p.partial), { hint: t("modal.preview.group.partialHint") }),
    ...group("unchanged", plain("unchanged", p.unchanged)),
    ...group("skipped", p.skipped.map((s) => ({ key: `skipped:${s.path}`, label: s.path, note: t(`modal.preview.skip.${s.reason}`) })), { separate: true }),
    ...group("uncovered", plain("uncovered", p.uncovered), { separate: true, hint: t("modal.preview.group.uncoveredHint") }),
  ];
}

/** `true`: schreiben. `decided`: die Gesamtprüfung hat schon Einträge in die Tabelle gelegt. */
export function openBatchPreview(app: App, preview: RunPreview, diff: NoteDiff, decided: boolean): Promise<boolean> {
  const p = preview;
  const reasons = [...(p.linksOff === true ? [t("batch.stopped.links-off")] : []), t("modal.preview.traces"), t("modal.preview.recent")];
  const notes = decided ? [t("modal.preview.entries")] : [];
  if (p.stopped !== undefined) notes.unshift(t(`batch.stopped.${p.stopped}`));
  const write = p.changes.length > 0 && p.stopped === undefined;
  return openPreviewCard(app, {
    title: t("modal.preview.title"), heading: tn("modal.preview.heading", p.changes.length), reasons, notes, diff,
    groups: (showDiff) => runGroups(p, showDiff),
    // Der Name aus der Vorschau, mit aufgelöster Namenskollision: `previewNote` kennt die anderen Notizen des Laufs nicht.
    diffName: (path) => ({ key: "modal.preview.newName", value: p.changes.find((c) => c.path === path)?.newName ?? null }),
    write: write ? { label: tn("modal.preview.write", p.changes.length), disabled: p.linksOff === true } : null,
  });
}
