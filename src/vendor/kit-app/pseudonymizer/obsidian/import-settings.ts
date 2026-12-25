// vendored from obsidian-kit@0.164.4, src/apps/pseudonymizer/obsidian/import-settings.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Die Import-Profile im Einstellungs-Tab (Spec pseudonymisierung-im-stapel §6): eine Zeile je Profil, Bearbeiten im Fenster (Kit `named-list-settings`). Nur am Desktop (`settings-tab.ts`).
import { Setting, type App, type SettingDefinitionItem } from "obsidian";
import { getLang, t } from "../../../kit/i18n";
import { confirmAction } from "../../../kit-obsidian/confirm";
import { FolderSuggest } from "../../../kit-obsidian/folder-suggest";
import { namedListSettingDefinition, type NamedListField } from "../../../kit-obsidian/named-list-settings";
import { importProfileProblems, loadSettings, newImportProfile, type ImportProfile, withImported } from "../core/settings";

export interface ImportSettingsHost {
  app: App;
  profiles(): readonly ImportProfile[];
  /** Der Ordner der Tabelle: kein Ziel darf darin liegen. */
  tableFolder(): string;
  save(profiles: ImportProfile[]): Promise<void>;
  update(): void;
}

/** Was in `data.json` stünde (normalisierte Pfade, unzulässige Werte fallen auf leer oder die Vorgabe). */
export const normalizeProfiles = (profiles: readonly ImportProfile[]): ImportProfile[] => loadSettings({ importProfiles: profiles }).importProfiles;

const isVaultFolder = (value: string): boolean => (loadSettings({ omitFolders: [value] }).omitFolders.length > 0);

/** Ob die Vorlage eines anhängenden Profils im Vault fehlt (`importProfileProblems` prüft nur den Pfad). */
export const templateMissing = (app: App, p: ImportProfile): boolean => p.rule === "append" && p.template !== "" && app.vault.getFileByPath(p.template) === null;

/** Der Kurzwert einer Zeile: Quellordner, oder was dem Profil fehlt. */
export function profileSummary(profile: ImportProfile, tableFolder: string, noTemplate = false): string {
  const found = importProfileProblems(profile, tableFolder);
  const problems = noTemplate && !found.includes("template") ? [...found, "template" as const] : found;
  return problems.length === 0 ? profile.sourceFolder : t("settings.import.problems", problems.map((p) => t(`settings.import.problem.${p}`)).join(", "));
}

type TextKey = "sourceFolder" | "pattern" | "dateField" | "timeField" | "heading" | "listField" | "linkPattern" | "template";
type FolderKey = "targetFolder" | "fallbackFolder";

export function importProfileFields(app: App): NamedListField<ImportProfile>[] {
  const text = (key: TextKey, name: string): NamedListField<ImportProfile> => ({ type: "text", key, label: t(`settings.import.${name}`), desc: t(`settings.import.${name}Desc`) });
  const folder = (key: FolderKey): NamedListField<ImportProfile> => ({
    type: "render",
    label: t(`settings.import.${key}`),
    desc: t(`settings.import.${key}Desc`),
    render: (setting, ctx) => {
      setting.addText((c) => {
        c.setValue(ctx.draft()[key]).onChange((v) => { ctx.set({ [key]: v.trim() }); });
        c.inputEl.setAttribute("aria-label", t(`settings.import.${key}`));
        new FolderSuggest(app, c.inputEl);
      });
    },
    validate: (draft) => (draft[key] !== "" && !isVaultFolder(draft[key]) ? t("settings.import.invalidFolder") : null),
  });
  return [
    {
      type: "text", key: "name", label: t("settings.import.name"), desc: t("settings.import.nameDesc"), required: true,
      validate: (value, _draft, others) => (others.some((o) => o.name.toLowerCase() === value.trim().toLowerCase()) ? t("settings.import.nameTaken") : null),
    },
    { type: "text", key: "sourceFolder", label: t("settings.import.sourceFolder"), desc: t("settings.import.sourceFolderDesc"), wide: true },
    text("pattern", "pattern"),
    { type: "dropdown", key: "rule", label: t("settings.import.rule"), options: { new: t("settings.import.rule.new"), append: t("settings.import.rule.append") } },
    folder("targetFolder"),
    {
      type: "render",
      label: t("settings.import.searchFolders"),
      desc: t("settings.import.searchFoldersDesc"),
      wide: true,
      render: (setting: Setting, ctx) => {
        setting.addTextArea((c) => {
          c.setValue(ctx.draft().searchFolders.join("\n")).onChange((v) => { ctx.set({ searchFolders: v.split("\n").map((x) => x.trim()).filter((x) => x !== "") }); });
          c.inputEl.setAttribute("aria-label", t("settings.import.searchFolders"));
        });
      },
      validate: (draft) => (draft.searchFolders.every(isVaultFolder) ? null : t("settings.import.invalidFolder")),
    },
    text("dateField", "dateField"),
    text("timeField", "timeField"),
    {
      type: "render",
      label: t("settings.import.windowMinutes"),
      desc: t("settings.import.windowMinutesDesc"),
      render: (setting: Setting, ctx) => {
        setting.addText((c) => {
          c.inputEl.type = "number";
          c.inputEl.setAttribute("aria-label", t("settings.import.windowMinutes"));
          c.setValue(String(ctx.draft().windowMinutes)).onChange((v) => { ctx.set({ windowMinutes: v.trim() === "" ? Number.NaN : Number(v) }); });
        });
      },
      validate: (draft) => (Number.isInteger(draft.windowMinutes) && draft.windowMinutes >= 0 && draft.windowMinutes <= 720 ? null : t("settings.import.windowMinutesInvalid")),
    },
    text("heading", "headingField"),
    text("linkPattern", "linkPattern"),
    text("listField", "listField"),
    text("template", "template"),
    folder("fallbackFolder"),
  ];
}

/** Je Profil eine Zeile: wie viele Importe gemerkt sind, und der Knopf, sie nach Rückfrage zu vergessen. */
export function importMemoryRows(host: ImportSettingsHost): SettingDefinitionItem[] {
  return host.profiles().map(({ name }): SettingDefinitionItem => ({
    name: t("settings.import.memory", name),
    render: (setting: Setting) => {
      // Bei jedem Zeichnen neu gelesen: ein Import dazwischen ändert die Zahl.
      const count = host.profiles().find((p) => p.name === name)?.imported.length ?? 0;
      setting.setDesc(t("settings.import.memoryDesc", count));
      setting.addButton((b) => {
        b.setButtonText(t("settings.import.forget")).setDisabled(count === 0).onClick(() => { void forgetImports(host, name); });
      });
    },
  }));
}

/** Vergisst die gemerkten Importe eines Profils, nach Rückfrage. */
export async function forgetImports(host: ImportSettingsHost, name: string): Promise<void> {
  const ok = await confirmAction(host.app, {
    title: t("settings.import.forget"), message: t("settings.import.forgetConfirm", name), confirmLabel: t("settings.import.forget"), cancelLabel: t("modal.cancel"),
  });
  if (!ok) return;
  await host.save(host.profiles().map((p) => (p.name === name ? withImported(p, []) : p)));
  host.update();
}

/** Das Bearbeitungsfenster hält eine Kopie vom Öffnen: gemerkte Importe gelten, wie sie jetzt stehen. */
const keepRemembered = (items: readonly ImportProfile[], now: readonly ImportProfile[]): ImportProfile[] =>
  items.map((p) => {
    const current = now.find((x) => x.name === p.name);
    return current === undefined ? p : { ...p, imported: current.imported, ...(current.released === undefined ? {} : { released: current.released }) };
  });

export function importProfilesDefinition(host: ImportSettingsHost): SettingDefinitionItem {
  return namedListSettingDefinition<ImportProfile>({
    app: host.app,
    heading: t("settings.import.heading"),
    lang: getLang() === "de" ? "de" : "en",
    texts: { add: t("settings.import.add"), empty: t("settings.import.empty"), newTitle: t("settings.import.new"), editTitle: t("settings.import.edit") },
    items: () => host.profiles(),
    onChange: (items) => host.save(normalizeProfiles(keepRemembered(items, host.profiles()))),
    update: () => { host.update(); },
    name: (p) => p.name,
    summary: (p) => profileSummary(p, host.tableFolder(), templateMissing(host.app, p)),
    createItem: () => newImportProfile(""),
    fields: importProfileFields(host.app),
  });
}
