// vendored from obsidian-kit@0.164.4, src/apps/pseudonymizer/obsidian/contact-flow.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// „Als Kontakt anlegen / ergänzen“ aus dem Prüffenster: Ziel wählen, Vorschau, erst nach Bestätigung schreiben. Je Person einzeln; geschrieben wird nur über `plan`/`execute` von calendar-notes.
import { ButtonComponent, Modal, Notice, Setting, type App } from "obsidian";
import { previewFieldDiff, type FieldDiffOutcome } from "../../../kit-obsidian/field-diff-modal";
import { errorMessage } from "../../../kit/error-message";
import { t } from "../../../kit/i18n";
import { restorePlaceholders } from "../../../kit/placeholder";
import { tableLookup, type PlaceholderTable } from "../../../kit/placeholder-table";
import { contactCollections, type CalendarNotesContactsApi, CnContact, CnTargetRef } from "../../../kit/calendar-notes-source";
import { additionsFor, matchingContacts, type Addition, type PersonData } from "../core/contact-propose";

interface Request { command: string; input: Record<string, unknown>; target: CnTargetRef }

type Target =
  | { kind: "new"; collectionId: string; label: string }
  | { kind: "add"; contact: CnContact; additions: Addition[]; label: string };

class ContactModal extends Modal {
  private index = 0;
  private name: string;
  private email: string;
  private tel: string;
  private addition = 0;
  private done: ((r: Request | null) => void) | null;

  constructor(app: App, private readonly person: PersonData, private readonly targets: Target[], private readonly already: string[], done: (r: Request | null) => void) {
    super(app);
    this.done = done;
    this.name = person.name;
    this.email = person.emails[0] ?? "";
    this.tel = person.tels[0] ?? "";
  }

  onOpen(): void {
    this.modalEl.addClass("okit-titled-modal");
    this.titleEl.setText(t("modal.contact.title", this.person.name));
    this.draw();
  }

  private draw(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("p", { cls: "pseu-note", text: t("modal.contact.hint") });
    for (const fn of this.already) contentEl.createEl("p", { cls: "pseu-note", text: t("modal.contact.already", fn) });
    new Setting(contentEl).setName(t("modal.contact.target")).addDropdown((d) => {
      this.targets.forEach((x, i) => { d.addOption(String(i), x.label); });
      d.setValue(String(this.index)).onChange((v) => { this.index = Number(v); this.addition = 0; this.draw(); });
    });
    const target = this.targets[this.index];
    if (target?.kind === "new") {
      new Setting(contentEl).setName(t("modal.contact.name")).addText((c) => { c.setValue(this.name).onChange((v) => { this.name = v; }); });
      this.pick(t("modal.review.kind.mail"), this.person.emails, this.email, (v) => { this.email = v; });
      this.pick(t("modal.review.kind.phone"), this.person.tels, this.tel, (v) => { this.tel = v; });
    } else if (target?.kind === "add") {
      new Setting(contentEl).setName(t("modal.contact.value")).addDropdown((d) => {
        target.additions.forEach((a, i) => { d.addOption(String(i), a.value); });
        d.setValue(String(this.addition)).onChange((v) => { this.addition = Number(v); });
      });
    }
    const buttons = contentEl.createDiv({ cls: "modal-button-container" });
    new ButtonComponent(buttons).setButtonText(t("modal.cancel")).onClick(() => { this.finish(null); });
    new ButtonComponent(buttons).setButtonText(t("modal.contact.preview")).setCta().onClick(() => { this.submit(); });
  }

  private pick(label: string, values: readonly string[], current: string, set: (v: string) => void): void {
    if (values.length === 0) return;
    new Setting(this.contentEl).setName(label).addDropdown((d) => {
      d.addOption("", t("modal.contact.none"));
      for (const v of values) d.addOption(v, v);
      d.setValue(current).onChange(set);
    });
  }

  private submit(): void {
    const target = this.targets[this.index];
    if (target === undefined) return;
    if (target.kind === "new") {
      const fn = this.name.trim();
      if (fn === "") { new Notice(t("modal.contact.noName")); return; }
      this.finish({ command: "contact.create", input: { fn, ...(this.email ? { email: this.email } : {}), ...(this.tel ? { tel: this.tel } : {}) }, target: { new: true, collectionId: target.collectionId } });
      return;
    }
    const a = target.additions[this.addition];
    if (a === undefined) return;
    this.finish({ command: a.command, input: { index: "new", value: a.value }, target: { uid: target.contact.uid, source: target.contact.source } });
  }

  onClose(): void {
    this.finish(null);
    this.contentEl.empty();
  }

  private finish(r: Request | null): void {
    if (this.done === null) return;
    const cb = this.done;
    this.done = null;
    cb(r);
    this.close();
  }
}

const FIELD_KEY: Readonly<Record<string, string>> = { fn: "modal.contact.name", emails: "modal.review.kind.mail", tels: "modal.review.kind.phone" };

/** Führt den ganzen Weg für eine Person. Schreibt nichts ohne Bestätigung der Vorschau; Fehler erscheinen als Meldung. */
export async function proposeContact(app: App, api: CalendarNotesContactsApi, person: PersonData, table: PlaceholderTable): Promise<void> {
  try {
    const contacts = await api.contacts();
    if ("error" in contacts) { new Notice(t("notice.contact.unavailable", contacts.error), 10_000); return; }
    const targets: Target[] = contactCollections(contacts).map((c) => ({ kind: "new", collectionId: c.collectionId, label: t("modal.contact.target.new", c.source) }));
    if (targets.length === 0) { new Notice(t("notice.contact.noCollection"), 10_000); return; }
    const already: string[] = [];
    for (const contact of matchingContacts(person, contacts)) {
      const additions = additionsFor(person, contact);
      if (additions.length === 0) already.push(contact.data.fn);
      else targets.push({ kind: "add", contact, additions, label: t("modal.contact.target.add", contact.data.fn, contact.source) });
    }
    const request = await new Promise<Request | null>((resolve) => { new ContactModal(app, person, targets, already, resolve).open(); });
    if (request === null) return;
    const plan = await api.plan(request.command, request.input, request.target);
    if ("error" in plan) { new Notice(t("notice.contact.failed", plan.error), 10_000); return; }
    // Bestehende Werte einer pseudonymisierenden Sammlung stehen als Platzhalter im Plan; die Vorschau zeigt den Klartext.
    const shown = (v: string | undefined): string | undefined => (v === undefined ? undefined : restorePlaceholders(v, tableLookup(table)).text);
    const rows = plan.diff.map((r) => {
      const before = shown(r.before);
      const after = shown(r.after);
      const key = FIELD_KEY[r.field];
      return { field: key === undefined ? r.field : t(key), ...(before !== undefined ? { before } : {}), ...(after !== undefined ? { after } : {}) };
    });
    await previewFieldDiff(app, {
      title: t("modal.contact.title", person.name),
      summary: shown(plan.summary) ?? "",
      hint: t("modal.contact.hint"),
      rows,
      texts: { field: t("modal.contact.field"), before: t("modal.contact.before"), after: t("modal.contact.after"), confirm: t("modal.contact.confirm"), cancel: t("modal.cancel") },
      run: async (): Promise<FieldDiffOutcome> => {
        const result = await api.execute(plan);
        if (!("ok" in result) || !result.ok) {
          const reason = "conflict" in result && result.conflict ? t("notice.contact.conflict") : t("notice.contact.failed", ("error" in result ? result.error : undefined) ?? "?");
          return { kind: "failed", message: reason };
        }
        new Notice(t(result.resynced === false ? "notice.contact.savedNoNote" : "notice.contact.saved"));
        return { kind: "done" };
      },
    });
  } catch (e) {
    new Notice(t("notice.contact.failed", errorMessage(e)), 10_000);
  }
}
