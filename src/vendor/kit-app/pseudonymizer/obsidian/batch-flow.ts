// vendored from obsidian-kit@0.164.4, src/apps/pseudonymizer/obsidian/batch-flow.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Ein Lauf über Ordner oder Vault mit seinen Fenstern (Spec pseudonymisierung-im-stapel §4): sammeln, Gesamtprüfung, Vorschau, schreiben, Ergebnis. Der Lauf selbst steht in `batch-run.ts`; hier sind Fortschritt, Fenster und Meldungen.
// Keine Meldung trägt Pfad, Name oder Inhalt: nur Zahlen und Gründe.
import { Notice } from "obsidian";
import type { App } from "obsidian";
import { t } from "../../../kit/i18n";
import type { FileFilter } from "../../../kit/file-filter";
import type { PlaceholderTable } from "../../../kit/placeholder-table";
import { actionNotice } from "../../../kit-obsidian/action-notice";
import { obsidianProgressPorts, startExportProgress, type ExportProgressPorts } from "../../../kit-obsidian/export-progress";
import type { OpenValue } from "../core/batch-scan";
import { MODEL_ROUNDS, runModelRounds } from "../core/model-check";
import type { TransformRequest } from "../../../kit/pseudonymizer-source";
import type { PlaceholderLanguage } from "../core/payload";
import type { Answer, Mark } from "../core/transform";
import { openBatchFilter } from "./batch-filter-modal";
import { openBatchPreview, openBatchRemaining, type NoteDiff } from "./batch-preview-modal";
import { openBatchReview } from "./batch-review-modal";
import { applyDecisions, collectRun, previewNote, previewRun, requestsOf, tokenisedDocuments, withConfirmed, writeRun, type BatchHost, type Remaining, type RunOutcome, type RunPreview } from "./batch-run";

/** Der Hinweis mit Fortschritt und Abbrechen. */
export interface RunProgress {
  signal: AbortSignal;
  report(done: number, total: number): void;
  close(): void;
}

export interface BatchUi {
  /** Die Quelle eingrenzen (`batch-filter-modal.ts`); `null`: abgebrochen. */
  filter(folder: string): Promise<FileFilter | null>;
  progress(label: string): RunProgress;
  review(open: readonly OpenValue[], table: PlaceholderTable, lang: PlaceholderLanguage): Promise<Map<string, Answer> | null>;
  preview(preview: RunPreview, diff: NoteDiff, decided: boolean): Promise<boolean>;
  /** Eine Meldung; `undo` fügt den Knopf zum Zurückholen an. */
  report(text: string, undo?: () => void): void;
  /** Das Fenster „Namen bleiben stehen“ nach dem Lauf. */
  remaining(list: readonly Remaining[], idsOnly?: boolean): void;
}

/** Kit `export-progress` mit Abbruch als `AbortSignal` (so nimmt ihn der Lauf). */
export function startRunProgress(label: string, ports: ExportProgressPorts = obsidianProgressPorts()): RunProgress {
  const controller = new AbortController();
  const progress = startExportProgress({
    strings: { running: (p) => (p.total > 0 ? `${label}: ${String(p.done)}/${String(p.total)}` : `${label} …`), writing: label, cancel: t("modal.cancel") },
    ports: { ...ports, openNotice: (text, cancel, onCancel) => ports.openNotice(text, cancel, () => { controller.abort(); onCancel(); }) },
  });
  return {
    signal: controller.signal,
    report: (done, total) => { void progress.checkpoint({ done, total }).catch(() => undefined); },
    close: () => { progress.finish(); progress.close(); },
  };
}

export function obsidianBatchUi(app: App): BatchUi {
  return {
    filter: (folder) => openBatchFilter(app, folder),
    progress: (label) => startRunProgress(label),
    review: (open, table, lang) => openBatchReview(app, open, table, lang),
    preview: (preview, diff, decided) => openBatchPreview(app, preview, diff, decided),
    remaining: (list, idsOnly) => { openBatchRemaining(app, list, idsOnly); },
    report: (text, undo) => {
      if (undo === undefined) new Notice(text, 10_000);
      else actionNotice(text, [{ label: t("batch.result.undo"), run: undo }]);
    },
  };
}

/** Die Zeilen des Ergebnisses: Zahlen und Gründe. */
export function resultText(o: RunOutcome): string {
  const lines: string[] = [];
  if (o.stopped === "snapshot-failed") return t("batch.stopped.snapshot-failed");
  if (o.stopped === "links-off" && o.changed === 0 && o.renamed === 0) return t("batch.stopped.links-off");
  lines.push(t("batch.result.summary", o.changed, o.renamed));
  if (o.skipped > 0) lines.push(t("batch.result.skipped", o.skipped));
  if (o.waiting > 0) lines.push(t("batch.result.waiting", o.waiting));
  if (o.errors > 0) lines.push(t("batch.result.errors", o.errors));
  if (o.stopped !== undefined) lines.push(`${t("batch.result.stopped", o.done, o.total)} ${t(`batch.stopped.${o.stopped}`)}`);
  if (o.linkBlocked > 0) lines.push(t("batch.result.linkBlocked", o.linkBlocked));
  if (o.remaining.length > 0) lines.push(t(o.idsOnly ? "batch.result.remainingIds" : "batch.result.remaining", o.remaining.length));
  if (o.snapshotIncomplete === true) lines.push(t("batch.result.incomplete"));
  return lines.join("\n");
}

async function withProgress<T>(ui: BatchUi, key: string, work: (p: RunProgress) => Promise<T>): Promise<T> {
  const p = ui.progress(t(key));
  try {
    return await work(p);
  } finally {
    p.close();
  }
}

const ctl = (p: RunProgress): { signal: AbortSignal; onProgress(done: number, total: number): void } => ({ signal: p.signal, onProgress: (done, total) => { p.report(done, total); } });

/** Die Modell-Prüfung zwischen Gesamtprüfung und Vorschau. `false`: der Lauf endet hier (abgebrochen oder Modell nicht nutzbar, mit Meldung); ohne lokales Modell wird nie still ohne Prüfung weitergeschrieben.
 *  Sonst `found` (> 0, wenn neue Werte entschieden wurden) und `marks`: die mit „ersetzen“ entschiedenen Werte, die alle weiteren Wege kennen müssen (`withConfirmed`). */
export async function runModelStep(host: BatchHost, ui: Pick<BatchUi, "progress" | "review" | "report">, requests: () => Promise<TransformRequest[]>, cancelled: string): Promise<{ found: number; marks: Mark[] } | false> {
  const model = host.model;
  if (model === undefined) return { found: 0, marks: [] };
  const marks: Mark[] = [];
  const controller = new AbortController();
  let progress: RunProgress | null = null;
  const close = (): void => { progress?.close(); progress = null; };
  let shown = 0;
  try {
    const list = await requests();
    const result = await runModelRounds({
      documents: () => tokenisedDocuments(withConfirmed(host, marks), list),
      ask: model.ask,
      ...(model.patternHost ? { patternHost: model.patternHost } : {}),
      table: () => host.memory.table(),
      review: (open, table) => { close(); return ui.review(open, table, host.memory.language()); },
      apply: async (open, answers) => {
        const done = await applyDecisions(host, open, answers);
        if (done.ok) marks.push(...open.filter((o) => (answers.get(o.key)?.action ?? "replace") === "replace").map((o): Mark => ({ value: o.value, kind: o.kind })));
        return done;
      },
      signal: controller.signal,
      onRound: (round, done, total) => {
        if (progress === null || shown !== round) {
          close();
          shown = round;
          progress = ui.progress(t("model.progress", round, MODEL_ROUNDS));
          progress.signal.addEventListener("abort", () => { controller.abort(); });
        }
        progress.report(done, total);
      },
    });
    close();
    if (result.kind === "cancelled") { ui.report(t(cancelled)); return false; }
    if (result.kind === "failed") { ui.report(t(`model.failed.${result.reason}`)); return false; }
    if (result.kind === "decide-failed") { ui.report(t(`batch.decide.${result.reason}`)); return false; }
    if (result.withheld > 0) ui.report(t("model.withheld", result.withheld));
    if (result.kind === "limit") ui.report(t("model.limit", result.rounds));
    return { found: result.found, marks };
  } finally {
    close();
  }
}

/** Der ganze Lauf. `undo` öffnet die Liste der Läufe. Wirft nicht. */
export async function runBatchFlow(host: BatchHost, filter: FileFilter, ui: BatchUi, undo: () => void, idsOnly = false): Promise<void> {
  try {
    const collected = await withProgress(ui, "batch.progress.collect", (p) => collectRun(host, filter, ctl(p)));
    if (collected.kind === "no-table") { ui.report(t(collected.reason === "locked" ? "notice.locked" : "notice.notSetUp")); return; }
    if (collected.kind === "cancelled") { ui.report(t("batch.cancelled")); return; }
    const scan = collected.scan;
    // „Nur Kennnummern“ fragt nichts: was offen bleibt, wird nicht angefasst (der Host ersetzt nur Kennnummern).
    if (!idsOnly && scan.open.length > 0) {
      const table = host.memory.table();
      if (table === null) { ui.report(t("notice.locked")); return; }
      const answers = await ui.review(scan.open, table, host.memory.language());
      if (answers === null) { ui.report(t("batch.cancelled")); return; }
      const decided = await applyDecisions(host, scan.open, answers);
      if (!decided.ok) { ui.report(t(`batch.decide.${decided.reason}`)); return; }
    }
    let checked = 0;
    let run = host;
    if (!idsOnly) {
      const step = await runModelStep(host, ui, () => requestsOf(host, scan.paths), "batch.cancelled");
      if (step === false) return;
      checked = step.found;
      run = withConfirmed(host, step.marks);
    }
    // Mit „Kennnummern ohne Rückfrage“ legt schon die Vorschau Einträge an; der Hinweis folgt dem, was die Tabelle wirklich bekommen hat.
    const tableBefore = host.memory.table();
    const preview = await withProgress(ui, "batch.progress.preview", (p) => previewRun(run, scan, ctl(p)));
    if (preview.stopped === "aborted") { ui.report(t("batch.cancelled")); return; }
    const go = await ui.preview(preview, (path) => previewNote(run, path), idsOnly || scan.open.length > 0 || checked > 0 || host.memory.table() !== tableBefore);
    if (!go) { if (preview.changes.length > 0) ui.report(t("batch.cancelled")); return; }
    const outcome = await withProgress(ui, "batch.progress.write", (p) => writeRun(run, preview, ctl(p)));
    ui.report(resultText(outcome), outcome.runId === undefined ? undefined : undo);
    if (outcome.remaining.length > 0) ui.remaining(outcome.remaining, outcome.idsOnly);
  } catch {
    // Die Meldung eines Fehlers kann Pfade nennen: nur der feste Satz.
    ui.report(t("notice.failed"));
  }
}
