// vendored from obsidian-kit@0.154.0, src/apps/pseudonymizer/obsidian/batch-preview-modal.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Die Vorschau eines Laufs (Spec pseudonymisierung-im-stapel §4 Schritt 4): Plan-Karte mit Gruppen (Kit `plan-card`), der Pflichttext zu Klartext-Resten, je Notiz auf Wunsch der Unterschied (nur Anzeige).
// Pfade sind hier Daten für das Fenster; sie gehen in keine Meldung. Das Fenster schreibt nichts.
import { ButtonComponent, Modal, Notice } from "obsidian";
import type { App } from "obsidian";
import { t, tn } from "../../../kit/i18n";
import { diffWords, wordDiffSegments } from "../../../kit/word-diff";
import { renderPlanCard, type PlanCardGroup, type PlanCardRow } from "../../../kit-obsidian/plan-card";
import { renderRedline } from "../../../kit-obsidian/redline";
import type { Remaining, RunPreview } from "./batch-run";

/** Vorher und nachher einer Notiz (`previewNote`). */
export type NoteDiff = (path: string) => Promise<{ before: string; after: string; newName: string | null } | null>;

/** Über dieser Länge je Seite wird nicht verglichen (der Wort-Diff großer Texte friert das Fenster ein). */
const DIFF_MAX_CHARS = 200_000;

class DiffModal extends Modal {
  constructor(app: App, private readonly path: string, private readonly diff: { before: string; after: string; newName: string | null }) { super(app); }

  onOpen(): void {
    this.modalEl.addClass("pseu-review-modal");
    this.titleEl.setText(this.path);
    const { before, after, newName } = this.diff;
    if (newName !== null) this.contentEl.createDiv({ cls: "pseu-note", text: t("modal.preview.newName", newName) });
    const box = this.contentEl.createDiv({ cls: "pseu-batch-diff" });
    if (before.length > DIFF_MAX_CHARS || after.length > DIFF_MAX_CHARS) box.setText(t("modal.preview.tooLarge"));
    else renderRedline(box, wordDiffSegments(before, after, diffWords(before, after).changes), { labels: { del: t("modal.preview.removed"), ins: t("modal.preview.added") } });
    const btns = this.contentEl.createDiv({ cls: "modal-button-container" });
    new ButtonComponent(btns).setButtonText(t("modal.preview.close")).onClick(() => { this.close(); });
  }

  onClose(): void { this.contentEl.empty(); }
}

/** Die Gruppe „Namen bleiben stehen“: Pfad und Art der Stelle, nie der Wert. */
function remainingGroup(remaining: readonly Remaining[]): PlanCardGroup[] {
  if (remaining.length === 0) return [];
  return [{
    id: "remaining", open: true, label: t("modal.preview.group.remaining", remaining.length), hint: t("modal.preview.group.remainingHint"),
    rows: remaining.map((r) => ({ key: `remaining:${r.path}`, label: r.path, note: t("modal.preview.place", r.places.map((p) => t(`modal.preview.place.${p}`)).join(", ")) })),
  }];
}

/** Nach dem Lauf: wo etwas stehen geblieben ist. */
class RemainingModal extends Modal {
  constructor(app: App, private readonly remaining: readonly Remaining[]) { super(app); }

  onOpen(): void {
    this.modalEl.addClass("pseu-review-modal");
    this.titleEl.setText(t("modal.remaining.title"));
    renderPlanCard(this.contentEl.createDiv({ cls: "pseu-review-scroll" }), { heading: t("batch.result.remaining", this.remaining.length), groups: remainingGroup(this.remaining) }, { moreText: (rest) => t("modal.preview.more", rest) });
    const btns = this.contentEl.createDiv({ cls: "modal-button-container" });
    new ButtonComponent(btns).setButtonText(t("modal.preview.close")).onClick(() => { this.close(); });
  }

  onClose(): void { this.contentEl.empty(); }
}

export function openBatchRemaining(app: App, remaining: readonly Remaining[]): void {
  new RemainingModal(app, remaining).open();
}

class BatchPreviewModal extends Modal {
  private done: ((go: boolean) => void) | null;

  constructor(app: App, private readonly preview: RunPreview, private readonly diff: NoteDiff, private readonly decided: boolean, done: (go: boolean) => void) {
    super(app);
    this.done = done;
  }

  onOpen(): void {
    this.modalEl.addClass("pseu-review-modal");
    this.titleEl.setText(t("modal.preview.title"));
    const p = this.preview;
    const reasons = [...(p.linksOff === true ? [t("batch.stopped.links-off")] : []), t("modal.preview.traces"), t("modal.preview.recent")];
    const notes = this.decided ? [t("modal.preview.entries")] : [];
    if (p.stopped !== undefined) notes.unshift(t(`batch.stopped.${p.stopped}`));
    renderPlanCard(this.contentEl.createDiv({ cls: "pseu-review-scroll" }), { heading: tn("modal.preview.heading", p.changes.length), reasons, notes, groups: this.groups() }, { moreText: (rest) => t("modal.preview.more", rest) });

    const btns = this.contentEl.createDiv({ cls: "modal-button-container" });
    const write = p.changes.length > 0 && p.stopped === undefined;
    new ButtonComponent(btns).setButtonText(write ? t("modal.cancel") : t("modal.preview.close")).onClick(() => { this.finish(false); });
    if (write) new ButtonComponent(btns).setCta().setButtonText(tn("modal.preview.write", p.changes.length)).setDisabled(p.linksOff === true).onClick(() => { this.finish(true); });
  }

  onClose(): void {
    this.finish(false);
    this.contentEl.empty();
  }

  private finish(go: boolean): void {
    if (!this.done) return;
    const cb = this.done;
    this.done = null;
    cb(go);
    this.close();
  }

  private groups(): PlanCardGroup[] {
    const p = this.preview;
    const plain = (prefix: string, paths: readonly string[]): PlanCardRow[] => paths.map((path) => ({ key: `${prefix}:${path}`, label: path }));
    const withDiff = (key: string, path: string, label: string): PlanCardRow => ({
      key, label, action: { label: t("modal.preview.diff"), ariaLabel: t("modal.preview.diffLabel", path), run: () => { void this.showDiff(path); } },
    });
    const group = (id: string, rows: PlanCardRow[], extra: { open?: boolean; separate?: boolean; hint?: string } = {}): PlanCardGroup[] =>
      (rows.length === 0 ? [] : [{ id, label: t(`modal.preview.group.${id}`, rows.length), rows, ...extra }]);
    return [
      ...group("change", p.changes.filter((c) => c.content).map((c) => withDiff(`change:${c.path}`, c.path, c.path)), { open: true }),
      ...group("rename", p.changes.filter((c) => c.newName !== null).map((c) => withDiff(`rename:${c.path}`, c.path, `${c.path} → ${c.newName ?? ""}`)), { open: true }),
      ...group("linkOnly", plain("linkOnly", p.linkOnly), { open: true, hint: t("modal.preview.group.linkOnlyHint") }),
      ...group("linkBlocked", plain("linkBlocked", p.linkBlocked), { open: true }),
      ...remainingGroup(p.remaining),
      ...group("errors", plain("errors", p.errors), { open: true }),
      ...group("waiting", plain("waiting", p.waiting), { open: true }),
      ...group("partial", plain("partial", p.partial), { hint: t("modal.preview.group.partialHint") }),
      ...group("unchanged", plain("unchanged", p.unchanged)),
      ...group("skipped", p.skipped.map((s) => ({ key: `skipped:${s.path}`, label: s.path, note: t(`modal.preview.skip.${s.reason}`) })), { separate: true }),
      ...group("uncovered", plain("uncovered", p.uncovered), { separate: true, hint: t("modal.preview.group.uncoveredHint") }),
    ];
  }

  private async showDiff(path: string): Promise<void> {
    const diff = await this.diff(path).catch(() => null);
    if (diff === null) { new Notice(t("modal.preview.diffGone")); return; }
    // Der Name aus der Vorschau, mit aufgelöster Namenskollision: `previewNote` kennt die anderen Notizen des Laufs nicht.
    new DiffModal(this.app, path, { ...diff, newName: this.preview.changes.find((c) => c.path === path)?.newName ?? null }).open();
  }
}

/** `true`: schreiben. `decided`: die Gesamtprüfung hat schon Einträge in die Tabelle gelegt. */
export function openBatchPreview(app: App, preview: RunPreview, diff: NoteDiff, decided: boolean): Promise<boolean> {
  return new Promise((resolve) => { new BatchPreviewModal(app, preview, diff, decided, resolve).open(); });
}
