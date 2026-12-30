// vendored from obsidian-kit@0.172.0, src/apps/pseudonymizer/obsidian/import-flow.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Ein Import mit seinen Fenstern (Spec pseudonymisierung-im-stapel §6): sammeln, Gesamtprüfung, Ziel-Wahl, Vorschau, schreiben, Ergebnis. Der Import selbst steht in `import-run.ts`.
// Keine Meldung trägt Pfad, Dateiname oder Inhalt: nur Zahlen und Gründe. Welche Dateien nicht erledigt sind, nennt das Fenster nach dem Import.
import { Notice } from "obsidian";
import type { App } from "obsidian";
import { t } from "../../../kit/i18n";
import { openLines, runModelStep, spacedLines, startRunProgress, type BatchUi, type RunProgress } from "./batch-flow";
import { openBatchReview } from "./batch-review-modal";
import { openImportOpen } from "./batch-preview-modal";
import { applyDecisions, type OpenNote } from "./batch-run";
import { choosableFiles, openImportMark, openImportPreview, openImportTargets, type FindMark, type ImportChoices } from "./import-modals";
import { collectImport, findImportMarks, importRequests, previewImport, writeImport, type ImportFile, type ImportHost, type ImportOutcome, type ImportPreview } from "./import-run";
import type { ImportProfile } from "../core/settings";
import type { OpenValue } from "../core/batch-scan";
import type { Mark } from "../core/transform";
import { actionNotice } from "../../../kit-obsidian/action-notice";

export interface ImportUi {
  progress(label: string): RunProgress;
  review: BatchUi["review"];
  targets(files: readonly ImportFile[]): Promise<ImportChoices | null>;
  /** `true`: schreiben; `"mark"`: „Weitere Namen markieren“; `{ removeMark }`: eine der `partly` entfernen. Danach kommt eine neue Vorschau. */
  preview(preview: ImportPreview, decided: boolean, partly: readonly Mark[]): Promise<boolean | "mark" | { removeMark: Mark }>;
  /** Das Fenster zum Nachmarkieren: die offenen Werte der Markierungen, oder `null` bei Abbruch. */
  mark(find: FindMark): Promise<OpenValue[] | null>;
  /** Eine Meldung; `undo` fügt den Knopf zum Zurückholen an. */
  report: BatchUi["report"];
  /** Das Fenster nach dem Import: welche Dateien nicht erledigt sind. */
  open(list: readonly OpenNote[]): void;
}

export function obsidianImportUi(app: App): ImportUi {
  return {
    progress: (label) => startRunProgress(label),
    review: (open, table, lang) => openBatchReview(app, open, table, lang),
    targets: (files) => openImportTargets(app, files),
    preview: (preview, decided, partly) => openImportPreview(app, preview, decided, partly),
    mark: (find) => openImportMark(app, find),
    report: (text, undo) => {
      if (undo === undefined) new Notice(text, 10_000);
      else actionNotice(text, [{ label: t("batch.result.undo"), run: undo }]);
    },
    open: (list) => { openImportOpen(app, list); },
  };
}

/** Die Zeilen des Ergebnisses: Zahlen und Gründe. */
export function importResultText(o: ImportOutcome): string {
  if (o.stopped === "snapshot-failed") return [t("batch.stopped.snapshot-failed"), ...openLines(o.open, "import.result.unconfirmed")].join("\n");
  const lines = [t("import.result.summary", o.created, o.appended), ...spacedLines(o.spaced)];
  if (o.unremembered > 0) lines.push(t("import.result.unremembered", o.unremembered));
  if (o.skipped > 0) lines.push(t("import.result.skipped", o.skipped));
  lines.push(...openLines(o.open, "import.result.unconfirmed"));
  if (o.held > 0) lines.push(t("import.result.held", o.held));
  if (o.waiting > 0) lines.push(t("batch.result.waiting", o.waiting));
  if (o.errors > 0) lines.push(t("batch.result.errors", o.errors));
  if (o.stopped !== undefined) lines.push(`${t("import.result.stopped")} ${t(`batch.stopped.${o.stopped}`)}`);
  if (o.snapshotIncomplete === true) lines.push(t("import.result.incomplete"));
  return lines.join("\n");
}

async function withProgress<T>(ui: ImportUi, key: string, work: (p: RunProgress) => Promise<T>): Promise<T> {
  const p = ui.progress(t(key));
  try {
    return await work(p);
  } finally {
    p.close();
  }
}

const ctl = (p: RunProgress): { signal: AbortSignal; onProgress(done: number, total: number): void } => ({ signal: p.signal, onProgress: (done, total) => { p.report(done, total); } });

/** Der ganze Import eines Profils. `undo` öffnet die Liste der Läufe. Wirft nicht. */
export async function runImportFlow(host: ImportHost, profile: ImportProfile, ui: ImportUi, undo: () => void): Promise<void> {
  try {
    const collected = await withProgress(ui, "import.progress.collect", (p) => collectImport(host, profile, ctl(p)));
    if (collected.kind === "no-table") { ui.report(t(collected.reason === "locked" ? "notice.locked" : "notice.notSetUp")); return; }
    if (collected.kind === "source-error") { ui.report(t(`import.source.${collected.reason}`)); return; }
    if (collected.kind === "cancelled") { ui.report(t("import.cancelled")); return; }
    const scan = collected.scan;
    if (scan.files.length === 0 && scan.skipped.length === 0 && scan.known.length === 0 && scan.repeated.length === 0) { ui.report(t("import.nothing")); return; }
    if (scan.open.length > 0) {
      const table = host.memory.table();
      if (table === null) { ui.report(t("notice.locked")); return; }
      const answers = await ui.review(scan.open, table, host.memory.language());
      if (answers === null) { ui.report(t("import.cancelled")); return; }
      const decided = await applyDecisions(host, scan.open, answers);
      if (!decided.ok) { ui.report(t(`batch.decide.${decided.reason}`)); return; }
    }
    const step = await runModelStep(host, ui, () => Promise.resolve(importRequests(scan)), "import.cancelled");
    if (step === false) return;
    let choices: ImportChoices = { targets: new Map(), again: new Set() };
    const choosable = choosableFiles(scan.files);
    if (choosable.length > 0) {
      const picked = await ui.targets(choosable);
      if (picked === null) { ui.report(t("import.cancelled")); return; }
      choices = picked;
    }
    // Die Vorschau zeigt, was in den Vault käme. Steht dort noch ein Name, den die Tabelle nicht kennt, markiert der Mensch ihn nach; dann entsteht die Vorschau neu (eine bleibende Antwort trägt die Tabelle).
    let decided = scan.open.length > 0 || step.found > 0;
    let preview: ImportPreview;
    // Die bisher angenommenen Markierungen, nur im Arbeitsspeicher und nur für diesen Lauf.
    const marks: Mark[] = [...step.marks];
    // Was nur teilweise frei steht: bleibt auch ohne Prüfung aktiv, damit die Datei nie still mit dem Rest importiert wird. Weg geht es nur über den Knopf in der Vorschau.
    const partly: Mark[] = [];
    for (const mark of step.marks) if ((await findImportMarks(host, scan, [mark], choices.again, marks)).problem === "partly") partly.push(mark);
    // Aus der Vorschau genommen: hält keine Datei mehr zurück. Was davon angenommen war, wird weiter ersetzt.
    const removed: Mark[] = [];
    const same = (a: Mark, b: Mark): boolean => a.value === b.value && a.kind === b.kind;
    const active = (): ImportHost => {
      if (marks.length + partly.length + removed.length === 0) return host;
      const held = [...marks, ...partly].filter((m) => !removed.some((r) => same(r, m)));
      return { ...host, ...(marks.length === 0 ? {} : host.marking(marks)), marks: held, ...(removed.length === 0 ? {} : { released: { values: removed, replaced: marks } }) };
    };
    for (;;) {
      preview = await withProgress(ui, "import.progress.preview", (p) => previewImport(active(), scan, choices.targets, ctl(p), choices.again));
      if (preview.stopped === "aborted") { ui.report(t("import.cancelled")); return; }
      const go = await ui.preview(preview, decided, [...partly]);
      if (typeof go === "object") {
        for (const [i, had] of [...partly.entries()].reverse()) if (same(had, go.removeMark)) partly.splice(i, 1);
        removed.push(go.removeMark);
        continue;
      }
      if (go !== "mark") {
        // Eine angehaltene Vorschau ist unvollständig und wird nie geschrieben.
        if (!go || preview.stopped !== undefined) { if (preview.changes.length > 0) ui.report(t("import.cancelled")); return; }
        break;
      }
      const marked = await ui.mark(async (mark) => {
        const found = await findImportMarks(host, scan, [mark], choices.again, marks);
        for (const [i, had] of [...removed.entries()].reverse()) if (same(had, mark)) removed.splice(i, 1);
        if (found.problem === "partly" && !partly.some((p) => same(p, mark))) partly.push(mark);
        return found;
      });
      if (marked === null) continue;
      if (marked.length > 0) {
        const table = host.memory.table();
        if (table === null) { ui.report(t("notice.locked")); return; }
        const answers = await ui.review(marked, table, host.memory.language());
        if (answers === null) continue;
        const done = await applyDecisions(host, marked, answers);
        if (!done.ok) { ui.report(t(`batch.decide.${done.reason}`)); return; }
        decided = true;
        marks.push(...marked.map((o): Mark => ({ value: o.value, kind: o.kind })));
      }
    }
    const outcome = await withProgress(ui, "import.progress.write", (p) => writeImport(active(), preview, ctl(p)));
    ui.report(importResultText(outcome), outcome.runId === undefined ? undefined : undo);
    if (outcome.open.length > 0) ui.open(outcome.open);
  } catch {
    // Die Meldung eines Fehlers kann Pfade oder Dateinamen nennen: nur der feste Satz.
    ui.report(t("notice.failed"));
  }
}
