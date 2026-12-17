// vendored from obsidian-kit@0.159.5, src/apps/pseudonymizer/obsidian/batch-filter-modal.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Das Fenster vor einem Ordner- oder Vault-Lauf: die Quelle nach Ordner, Tag und Eigenschaft eingrenzen. Leere Felder grenzen nicht ein.
// Das Fenster liest und schreibt nichts; gesammelt wird erst nach „Prüfen“ (`batch-flow.ts`).
import { Modal, Notice, Setting } from "obsidian";
import type { App } from "obsidian";
import { t } from "../../../kit/i18n";
import { EMPTY_FILE_FILTER, type FileFilter } from "../../../kit/file-filter";
import { FolderSuggest } from "../../../kit-obsidian/folder-suggest";

class BatchFilterModal extends Modal {
  private readonly input: { folder: string; tag: string; key: string; value: string };
  private done: ((filter: FileFilter | null) => void) | null;

  constructor(app: App, folder: string, done: (filter: FileFilter | null) => void) {
    super(app);
    this.input = { folder, tag: "", key: "", value: "" };
    this.done = done;
  }

  onOpen(): void {
    this.titleEl.setText(t("modal.filter.title"));
    this.contentEl.createDiv({ cls: "pseu-note", text: t("modal.filter.hint") });
    this.row("folder", (el) => { new FolderSuggest(this.app, el); });
    this.row("tag");
    this.row("key");
    this.row("value");
    new Setting(this.contentEl)
      .addButton((b) => b.setButtonText(t("modal.cancel")).onClick(() => { this.finish(null); }))
      .addButton((b) => b.setCta().setButtonText(t("modal.filter.check")).onClick(() => { this.submit(); }));
  }

  onClose(): void {
    this.finish(null);
    this.contentEl.empty();
  }

  private row(id: keyof BatchFilterModal["input"], attach?: (el: HTMLInputElement) => void): void {
    new Setting(this.contentEl).setName(t(`modal.filter.${id}`)).addText((text) => {
      text.setValue(this.input[id]).onChange((v) => { this.input[id] = v; });
      attach?.(text.inputEl);
    });
  }

  /** Eine halbe Eigenschaft würde still wegfallen und den Lauf ausweiten: dann bleibt das Fenster offen. */
  private submit(): void {
    const folder = this.input.folder.trim();
    const tag = this.input.tag.trim();
    const key = this.input.key.trim();
    const value = this.input.value.trim();
    if ((key === "") !== (value === "")) { new Notice(t("modal.filter.pair")); return; }
    this.finish({ ...EMPTY_FILE_FILTER, folder: folder === "" ? null : folder, tag: tag === "" ? null : tag, field: key === "" ? null : { key, value } });
  }

  private finish(filter: FileFilter | null): void {
    if (!this.done) return;
    const cb = this.done;
    this.done = null;
    cb(filter);
    this.close();
  }
}

/** `folder`: die Vorbelegung (leer: der ganze Vault). `null`: abgebrochen. */
export function openBatchFilter(app: App, folder: string): Promise<FileFilter | null> {
  return new Promise((resolve) => { new BatchFilterModal(app, folder, resolve).open(); });
}
