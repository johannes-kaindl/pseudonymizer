// vendored from obsidian-kit@0.173.0, src/apps/pseudonymizer/obsidian/import-modals.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Die Fenster des Imports (Spec pseudonymisierung-im-stapel §6): Ziel-Wahl und Vorschau (dasselbe Fenster wie beim Ordner-Lauf, `batch-preview-modal.ts`).
// Dateinamen der Quelle sind Klartext: sie stehen nur in diesen Fenstern, nie in einer Meldung.
import { ButtonComponent, Modal, Notice, Setting } from "obsidian";
import type { App } from "obsidian";
import { getLang, t, tn } from "../../../kit/i18n";
import type { PlanCardGroup, PlanCardRow } from "../../../kit-obsidian/plan-card";
import type { OpenValue } from "../core/batch-scan";
import type { CandidateKind, Mark } from "../core/transform";
import { diffRow, openPreviewChoice, spacedGroup, type PreviewCard, type PreviewChoice } from "./batch-preview-modal";
import { IMPORT_MARK_KINDS, importDiff, type ImportFile, type ImportPreview, type MarkSearch } from "./import-run";
import { KIND_KEY } from "./review-modal";

/** Mehr als eine mögliche Ziel-Notiz oder nur eine vom selben Tag. */
const hasTargetChoice = (f: ImportFile): boolean => f.role === "append" && f.matches.length !== 1 && f.matches.length + f.sameDay.length > 0;

/** Die Dateien, für die es etwas zu wählen gibt: ein Ziel zum Anhängen, oder ob eine geänderte, früher importierte Datei noch einmal hinein soll. */
export function choosableFiles(files: readonly ImportFile[]): ImportFile[] {
  return files.filter((f) => f.previous !== undefined || hasTargetChoice(f));
}

export interface ImportChoices {
  /** Je Quelldatei die Ziel-Notiz oder `null` (neue Notiz). */
  targets: Map<string, string | null>;
  /** Die geänderten Dateien, die noch einmal importiert werden; alle anderen bleiben ausgelassen. */
  again: Set<string>;
}

const day = (at: number): string => new Date(at).toLocaleDateString(getLang() === "de" ? "de-DE" : "en-GB");

/** Die Wahlmöglichkeiten einer Datei; der leere Wert heißt „neue Notiz“. */
export function targetOptions(file: ImportFile): Record<string, string> {
  return Object.fromEntries([["", t("import.targets.new")], ...file.matches.map((p): [string, string] => [p, p]), ...file.sameDay.map((p): [string, string] => [p, t("import.targets.sameDayOption", p)])]);
}

class TargetModal extends Modal {
  private done: ((choices: ImportChoices | null) => void) | null;
  /** Ohne Wahl: neue Notiz, und eine geänderte Datei bleibt ausgelassen. */
  private readonly choices: ImportChoices;

  constructor(app: App, private readonly files: readonly ImportFile[], done: (choices: ImportChoices | null) => void) {
    super(app);
    this.done = done;
    this.choices = { targets: new Map(files.filter(hasTargetChoice).map((f) => [f.source, null])), again: new Set() };
  }

  onOpen(): void {
    this.modalEl.addClass("pseu-review-modal");
    this.titleEl.setText(t("import.targets.title"));
    this.contentEl.createDiv({ cls: "pseu-review-summary", text: t("import.targets.intro") });
    const list = this.contentEl.createDiv({ cls: "pseu-review-scroll" });
    for (const file of this.files) {
      if (file.previous !== undefined) {
        new Setting(list).setName(file.source).setDesc(t("import.targets.changed", day(file.previous.at))).addDropdown((d) => {
          d.addOptions({ "": t("import.targets.leave"), again: t("import.targets.again") }).setValue("").onChange((v) => {
            if (v === "again") this.choices.again.add(file.source);
            else this.choices.again.delete(file.source);
          });
        });
      }
      if (!hasTargetChoice(file)) continue;
      new Setting(list).setName(file.source).setDesc(t(file.matches.length > 1 ? "import.targets.several" : "import.targets.sameDay")).addDropdown((d) => {
        d.addOptions(targetOptions(file)).setValue("").onChange((v) => { this.choices.targets.set(file.source, v === "" ? null : v); });
      });
    }
    const btns = this.contentEl.createDiv({ cls: "modal-button-container" });
    new ButtonComponent(btns).setButtonText(t("modal.cancel")).onClick(() => { this.finish(null); });
    new ButtonComponent(btns).setCta().setButtonText(t("import.targets.next")).onClick(() => { this.finish(this.choices); });
  }

  onClose(): void {
    this.finish(null);
    this.contentEl.empty();
  }

  private finish(choices: ImportChoices | null): void {
    if (!this.done) return;
    const cb = this.done;
    this.done = null;
    cb(choices);
    this.close();
  }
}

/** Je Quelldatei die Wahl; insgesamt `null`: abgebrochen. */
export function openImportTargets(app: App, files: readonly ImportFile[]): Promise<ImportChoices | null> {
  return new Promise((resolve) => { new TargetModal(app, files, resolve).open(); });
}

function importGroups(p: ImportPreview, showDiff: (path: string) => void, partly: readonly Mark[], choose?: (choice: PreviewChoice) => void): PlanCardGroup[] {
  const existing = new Set(p.targets.filter((x) => x.existing).map((x) => x.path));
  const rows = (append: boolean): PlanCardRow[] => p.changes.filter((c) => existing.has(c.newName ?? "") === append)
    .map((c) => ({ ...diffRow(`change:${c.path}`, c.path, `${c.path} → ${c.newName ?? ""}`, showDiff), ...(p.again.has(c.path) ? { note: t("import.preview.again") } : {}) }));
  const plain = (prefix: string, paths: readonly string[]): PlanCardRow[] => paths.map((path) => ({ key: `${prefix}:${path}`, label: path }));
  const group = (id: string, list: PlanCardRow[], extra: { open?: boolean; separate?: boolean; hint?: string } = {}): PlanCardGroup[] =>
    (list.length === 0 ? [] : [{ id, label: t(id, list.length), rows: list, ...extra }]);
  const changed = p.scan.files.filter((f) => f.previous !== undefined && !p.again.has(f.source));
  const skippedRows: PlanCardRow[] = [
    ...p.scan.known.map((k) => ({ key: `known:${k.path}`, label: k.path, note: t("import.preview.skip.known", day(k.at)) })),
    ...p.scan.repeated.map((path) => ({ key: `repeated:${path}`, label: path, note: t("import.preview.skip.repeated") })),
    ...p.present.map((path) => ({ key: `present:${path}`, label: path, note: t("import.preview.skip.present") })),
    ...p.skipped.map((s) => ({ key: `skipped:${s.path}`, label: s.path, note: t(s.reason === "mail" ? "import.preview.skip.mail" : `modal.preview.skip.${s.reason}`) })),
  ];
  // Die aktiven Teil-Markierungen halten Dateien zurück; nur der Knopf nimmt eine weg. Der Wortlaut steht wie die Dateinamen nur im Fenster.
  const partlyRows: PlanCardRow[] = partly.map((mark, i) => ({
    key: `partly:${String(i)}`, label: mark.value, note: t(KIND_KEY[mark.kind]),
    action: { label: t("import.preview.partly.remove"), ariaLabel: t("import.preview.partly.removeLabel", mark.value), run: () => { choose?.({ removeMark: mark }); } },
  }));
  return [
    ...group("import.preview.group.partly", partlyRows, { open: true, hint: t("import.preview.group.partlyHint") }),
    ...group("import.preview.group.stays", plain("stays", p.stays), { open: true, hint: t("import.preview.group.staysHint") }),
    ...group("import.preview.group.new", rows(false), { open: true }),
    ...group("import.preview.group.append", rows(true), { open: true }),
    ...spacedGroup(p.changes),
    // Nur die Art der Stelle, nie der Wert.
    ...group("import.preview.group.changed", changed.map((f) => ({ key: `changed:${f.source}`, label: f.source, note: t("import.preview.skip.changed", day(f.previous?.at ?? 0)) })),
      { open: true, hint: t("import.preview.group.changedHint") }),
    ...group("import.preview.group.remaining", p.remaining.map((r) => ({ key: `remaining:${r.path}`, label: r.path, note: p.partlyMarked?.includes(r.path) === true ? t("import.preview.partlyMarked") : t("modal.preview.place", r.places.map((x) => t(`modal.preview.place.${x}`)).join(", ")) })),
      { open: true, hint: t("import.preview.group.remainingHint") }),
    ...group("import.preview.group.unlinked", plain("unlinked", p.unlinked), { open: true, hint: t("import.preview.group.unlinkedHint") }),
    ...group("import.preview.group.linkedEarlier", plain("linked", p.linkedEarlier), { open: true }),
    ...group("import.preview.group.shortRepeat", plain("short", p.shortRepeat), { open: true, hint: t("import.preview.group.shortRepeatHint") }),
    ...group("import.preview.group.elsewhere", plain("elsewhere", p.elsewhere), { open: true, hint: t("import.preview.group.elsewhereHint") }),
    ...group("import.preview.group.errors", p.errors.map((path) => ({ key: `errors:${path}`, label: path, ...(p.noTemplate.includes(path) ? { note: t("import.preview.noTemplate") } : {}) })), { open: true }),
    ...group("modal.preview.group.waiting", plain("waiting", p.waiting), { open: true }),
    ...group("modal.preview.group.skipped", skippedRows, { separate: true }),
  ];
}

/** Die Vorschau eines Imports. Wurde sie angehalten (`stopped`), gibt es keinen Knopf zum Schreiben. */
export function importCard(preview: ImportPreview, decided: boolean, partly: readonly Mark[] = []): PreviewCard {
  const count = preview.changes.length;
  const notes = decided ? [t("modal.preview.entries")] : [];
  if (preview.stopped !== undefined) notes.unshift(t(`batch.stopped.${preview.stopped}`));
  return {
    title: t("import.preview.title"),
    heading: tn("import.preview.heading", count),
    reasons: [t("import.preview.memory"), t("import.preview.source"), t("import.preview.markHint")],
    notes,
    groups: (showDiff, choose) => importGroups(preview, showDiff, partly, choose),
    diff: (source) => Promise.resolve(importDiff(preview, source)),
    diffName: (source) => ({ key: "import.preview.targetNote", value: preview.changes.find((c) => c.path === source)?.newName ?? null }),
    write: count > 0 && preview.stopped === undefined ? { label: tn("import.preview.write", count), disabled: false } : null,
    // Ein Name, den die Tabelle nicht kennt, steht sonst im Klartext im Vault: der Weg zum Nachmarkieren ist bei jeder Vorschau da, die nicht angehalten wurde.
    // Ohne eine Datei, die hineingeht, gibt es nichts nachzumarkieren.
    ...(preview.stopped === undefined && count > 0 ? { more: { label: t("import.preview.mark"), title: t("import.preview.mark.title") } } : {}),
  };
}

/** `true`: schreiben; `"mark"`: der Knopf „Weitere Namen markieren“; `{ removeMark }`: eine Teil-Markierung entfernen (in beiden Fällen kommt eine neue Vorschau). */
export async function openImportPreview(app: App, preview: ImportPreview, decided: boolean, partly: readonly Mark[] = []): Promise<boolean | "mark" | { removeMark: Mark }> {
  const choice = await openPreviewChoice(app, importCard(preview, decided, partly));
  if (typeof choice === "object") return choice;
  return choice === "more" ? "mark" : choice === "write";
}

// ---- Weitere Namen markieren ---------------------------------------------------------------------------------------------------------------

/** Sucht einen Wortlaut in den Dateien dieses Imports: die offenen Werte, oder warum es keine gibt. */
export type FindMark = (mark: Mark) => Promise<MarkSearch>;

class MarkModal extends Modal {
  private done: ((found: OpenValue[] | null) => void) | null;
  private readonly found = new Map<string, OpenValue>();
  private value = "";
  private kind: CandidateKind = "person";
  private listEl: HTMLElement | null = null;
  private inputEl: HTMLInputElement | null = null;
  private nextBtn: ButtonComponent | null = null;
  private busy = false;

  constructor(app: App, private readonly find: FindMark, done: (found: OpenValue[] | null) => void) {
    super(app);
    this.done = done;
  }

  onOpen(): void {
    this.modalEl.addClass("pseu-review-modal");
    this.titleEl.setText(t("import.mark.title"));
    this.contentEl.createDiv({ cls: "pseu-review-summary", text: t("import.mark.intro") });
    const add = (): void => { void this.add(); };
    new Setting(this.contentEl).setName(t("import.mark.value")).addText((c) => {
      c.setPlaceholder(t("import.mark.placeholder")).onChange((v) => { this.value = v; });
      this.inputEl = c.inputEl;
      c.inputEl.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); add(); } });
    });
    new Setting(this.contentEl).setName(t("import.mark.as")).addDropdown((d) => {
      d.addOptions(Object.fromEntries(IMPORT_MARK_KINDS.map((k) => [k, t(KIND_KEY[k])]))).setValue(this.kind).onChange((v) => { this.kind = v as CandidateKind; });
    }).addButton((b) => b.setButtonText(t("import.mark.add")).onClick(add));
    this.listEl = this.contentEl.createDiv({ cls: "pseu-review-scroll" });
    const btns = this.contentEl.createDiv({ cls: "modal-button-container" });
    new ButtonComponent(btns).setButtonText(t("modal.cancel")).onClick(() => { this.finish(null); });
    this.nextBtn = new ButtonComponent(btns).setCta().setButtonText(t("modal.batch.next")).onClick(() => { this.finish([...this.found.values()]); });
    this.update();
  }

  onClose(): void {
    this.finish(null);
    this.contentEl.empty();
  }

  private update(): void {
    this.nextBtn?.setDisabled(this.found.size === 0 || this.busy);
    const list = this.listEl;
    if (list === null) return;
    list.empty();
    for (const o of this.found.values()) list.createDiv({ cls: "pseu-note", text: t("import.mark.line", o.value, t(KIND_KEY[o.kind]), tn("modal.batch.files", o.files.length)) });
  }

  private async add(): Promise<void> {
    const value = this.value.trim();
    if (value === "" || this.busy) { if (value === "") new Notice(t("import.mark.none")); return; }
    this.busy = true;
    this.update();
    const before = this.found.size;
    let problem: MarkSearch["problem"];
    try {
      const search = await this.find({ value, kind: this.kind });
      problem = search.problem;
      for (const o of search.values) if (!this.found.has(o.key)) this.found.set(o.key, o);
    } finally {
      this.busy = false;
    }
    if (problem === "partly") new Notice(t("import.mark.partly"), 10_000);
    if (problem === "partly" && this.found.size === before) { this.value = ""; if (this.inputEl !== null) this.inputEl.value = ""; }
    else if (this.found.size === before) new Notice(t(problem === undefined ? "import.mark.notFound" : `import.mark.${problem}`));
    else { this.value = ""; if (this.inputEl !== null) this.inputEl.value = ""; }
    this.update();
  }

  private finish(found: OpenValue[] | null): void {
    if (!this.done) return;
    const cb = this.done;
    this.done = null;
    cb(found);
    this.close();
  }
}

/** Die offenen Werte der Markierungen, oder `null` bei Abbruch. */
export function openImportMark(app: App, find: FindMark): Promise<OpenValue[] | null> {
  return new Promise((resolve) => { new MarkModal(app, find, resolve).open(); });
}
