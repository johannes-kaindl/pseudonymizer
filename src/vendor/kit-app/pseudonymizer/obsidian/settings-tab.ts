// vendored from obsidian-kit@0.178.0, src/apps/pseudonymizer/obsidian/settings-tab.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { Platform, PluginSettingTab, Setting, type App, type SettingDefinitionItem } from "obsidian";
import { visibleVaultFile } from "../../../kit/visible-path";
import type { PseudonymizerApp } from "./app";
import { importProfileProblems, loadSettings, RULE_GROUPS, withFolder, type CopyMode, type RuleGroup } from "../core/settings";
import { importMemoryRows, importProfilesDefinition, type ImportSettingsHost, templateMissing } from "./import-settings";
import { createModelConnection } from "./model-client";
import type { LlmConnection } from "../../../kit-obsidian/llm-connection";
import type { PatternSet } from "../core/patterns";
import { lineListSettingDefinition } from "../../../kit-obsidian/line-list-setting";
import { getLang, t } from "../../../kit/i18n";
import { confirmAction, type ConfirmOptions } from "../../../kit-obsidian/confirm";
import { FolderSuggest } from "../../../kit-obsidian/folder-suggest";
import { refreshSettingsTab } from "../../../kit-obsidian/settings_walker";
import { installSettingsOverviewRefresh, settingsOverviewDefinitions, type SettingsArea } from "../../../kit-obsidian/settings-overview";
import { buildSegmentedControl } from "../../../kit-obsidian/segmented-control";
import { statusBarSettingDefinition } from "../../../kit-obsidian/status-bar-item";

const RULE_PREFIX = "rules.";
const isRuleGroup = (x: string): x is RuleGroup => (RULE_GROUPS as readonly string[]).includes(x);

/** Was die Einstellungen über die Muster-Datei sagen: Zahl der laufenden Muster, je abgelehntem der Grund, je laufendem der Hinweis. */
export function patternStatusLines(set: PatternSet | null): { text: string; warning: boolean }[] {
  if (set === null) return [];
  if (set.fileError !== null) return [{ text: t(`settings.patterns.file.${set.fileError}`), warning: true }];
  return [
    { text: t("settings.patterns.active", set.rules.length), warning: false },
    ...set.rejected.map((r) => ({ text: t("settings.patterns.rejected", r.name, t(`settings.patterns.reason.${r.reason}`)), warning: true })),
    ...set.rules.filter((r) => r.nearlyBroad.length > 0).map((r) => ({ text: t("settings.patterns.nearlyBroad", r.name), warning: false })),
  ];
}

export type FolderResult = { ok: true } | { ok: false; reason: "invalid" | "declined" };

/** Was der Tab von der App braucht (`PseudonymizerApp` erfüllt es). */
export type SettingsHost = Pick<PseudonymizerApp, "plugin" | "settings" | "saveSettings" | "folderLocked" | "waitingFolder" | "patterns" | "modelHost">;

export class PseudonymizerSettingTab extends PluginSettingTab {
  constructor(app: App, private readonly host: SettingsHost, private readonly confirm: (opts: ConfirmOptions) => Promise<boolean> = (opts) => confirmAction(app, opts)) {
    super(app, host.plugin);
    installSettingsOverviewRefresh(this, () => this.areas());
  }

  /** Deklarativ: Obsidian rendert die Definitionen selbst. Die Seite kommt aus der Kit-Übersicht (Einstellungs-Angleichung Runde 2); die Hilfe-Zeile (UI-STANDARD §8) ist immer das ERSTE Element. */
  getSettingDefinitions(): SettingDefinitionItem[] {
    return settingsOverviewDefinitions({ help: { repo: "pseudonymizer" }, areas: this.areas(), lang: getLang() });
  }

  /** Dieselbe Funktion speist `getSettingDefinitions()` und die Auffrischung nach `setControlValue`. */
  private areas(): SettingsArea[] {
    return [
      {
        kind: "fach",
        name: t("settings.group.copy"),
        desc: t("settings.area.copyDesc"),
        items: [{ name: t("settings.copy.name"), desc: t("settings.copy.desc"), render: (s) => { this.renderCopyMode(s); } }],
      },
      {
        kind: "fach",
        name: t("settings.group.rules"),
        desc: t("settings.area.rulesDesc"),
        items: [
          ...RULE_GROUPS.map((g): SettingDefinitionItem => ({
            name: t(`settings.rule.${g}`), desc: t(`settings.rule.${g}Desc`), control: { type: "toggle", key: RULE_PREFIX + g },
          })),
          { name: t("settings.ids.name"), desc: t("settings.ids.desc"), control: { type: "toggle", key: "replaceIds" } },
          { name: t("settings.patterns.name"), desc: t("settings.patterns.desc"), render: (s) => { this.renderPatternFile(s); } },
        ],
      },
      {
        kind: "fach",
        name: t("settings.group.batch"),
        desc: t("settings.area.batchDesc"),
        items: [lineListSettingDefinition({
          name: t("settings.omit.name"),
          desc: t("settings.omit.desc"),
          lang: getLang() === "de" ? "de" : "en",
          value: () => this.host.settings.omitFolders.join("\n"),
          validate: (entry) => (loadSettings({ omitFolders: [entry] }).omitFolders.length === 0 ? t("settings.omit.invalid") : null),
          onChange: async (_text, entries) => {
            this.host.settings.omitFolders = loadSettings({ omitFolders: entries }).omitFolders;
            await this.host.saveSettings();
          },
        })],
      },
      // Der Import liest Ordner außerhalb des Vaults: am Telefon gibt es ihn nicht, also auch keine Profile.
      ...(Platform.isDesktopApp ? [this.importArea()] : []),
      {
        kind: "fach",
        name: t("settings.group.model"),
        desc: t("settings.area.modelDesc"),
        items: [
          { name: t("settings.model.name"), desc: t("settings.model.desc"), control: { type: "toggle", key: "modelCheck" } },
          { name: t("settings.model.endpoint"), desc: t("settings.model.endpointDesc"), render: (s) => { this.renderModelConnection(s); } },
        ],
      },
      {
        kind: "storage",
        items: [{ name: t("settings.folder.name"), desc: t("settings.folder.desc"), render: (s) => { this.renderFolder(s); } }],
      },
      {
        kind: "appearance",
        items: [
          statusBarSettingDefinition({
            value: this.host.settings.showStatusBar,
            onChange: (v) => this.setControlValue("showStatusBar", v),
            strings: { lang: getLang(), name: t("settings.statusBar.name"), desc: t("settings.statusBar.desc") },
          }),
        ],
      },
    ];
  }

  private importArea(): SettingsArea {
    // live gelesen: ein offenes Fenster überlebt das Neueinlesen der Einstellungen und schriebe sonst in das abgelöste Objekt
    const host: ImportSettingsHost = {
      app: this.app,
      profiles: () => this.host.settings.importProfiles,
      tableFolder: () => this.host.settings.folder,
      save: async (profiles) => { this.host.settings.importProfiles = profiles; await this.host.saveSettings(); },
      update: () => { refreshSettingsTab(this); },
    };
    return {
      kind: "fach",
      name: t("settings.group.import"),
      status: () => (this.host.settings.importProfiles.some((p) => importProfileProblems(p, this.host.settings.folder).length > 0 || templateMissing(this.app, p)) ? "warning" : null),
      items: [{ name: t("settings.import.intro"), desc: t("settings.import.introDesc") }, importProfilesDefinition(host), ...importMemoryRows(host)],
    };
  }

  /** Host-Vertrag der deklarativen Controls (nativ ab 1.13 und im Kit-Walker). */
  getControlValue(key: string): unknown {
    const s = this.host.settings;
    if (key.startsWith(RULE_PREFIX)) {
      const g = key.slice(RULE_PREFIX.length);
      return isRuleGroup(g) ? s.rules[g] : undefined;
    }
    switch (key) {
      case "showStatusBar": return s.showStatusBar;
      case "replaceIds": return s.replaceIds;
      case "modelCheck": return s.modelCheck;
      case "copyMode": return s.copyMode;
      case "folder": return s.folder;
      default: return undefined;
    }
  }

  async setControlValue(key: string, value: unknown): Promise<void> {
    const s = this.host.settings;
    if (key.startsWith(RULE_PREFIX)) {
      const g = key.slice(RULE_PREFIX.length);
      if (!isRuleGroup(g)) return;
      s.rules[g] = Boolean(value);
    } else if (key === "showStatusBar") {
      s.showStatusBar = Boolean(value);
    } else if (key === "modelCheck") {
      s.modelCheck = Boolean(value);
    } else if (key === "replaceIds") {
      s.replaceIds = Boolean(value);
    } else if (key === "copyMode") {
      if (value !== "placeholder" && value !== "as-shown") return;
      s.copyMode = value;
    } else {
      return;
    }
    await this.host.saveSettings();
  }

  /** Setzt den Ordner der Tabelle. Ist die Tabelle schon eingerichtet, fragt es zuerst und sagt, dass nichts verschoben wird. */
  async setFolder(raw: string): Promise<FolderResult> {
    const next = withFolder(this.host.settings, raw);
    if ("error" in next) return { ok: false, reason: "invalid" };
    if (next.folder === this.host.settings.folder) return { ok: true };
    if (this.host.folderLocked()) {
      const yes = await this.confirm({ title: t("modal.folder.title"), message: t("modal.folder.message"), confirmLabel: t("modal.folder.confirm"), cancelLabel: t("modal.cancel"), warning: false });
      if (!yes) return { ok: false, reason: "declined" };
    }
    this.host.settings.folder = next.folder;
    await this.host.saveSettings();
    return { ok: true };
  }

  private renderFolder(setting: Setting): void {
    setting.setName(t("settings.folder.name")).setDesc(t("settings.folder.desc"));
    const note = setting.descEl.createDiv({ cls: "pseu-note" });
    if (this.host.folderLocked()) note.setText(t("settings.folder.locked"));
    const waiting = this.host.waitingFolder();
    if (waiting !== null) setting.descEl.createDiv({ cls: "pseu-warning", text: t("settings.folder.waiting", waiting) });
    setting.addText((tx) => {
      tx.setValue(this.host.settings.folder);
      tx.inputEl.setAttribute("aria-label", t("settings.folder.name"));
      new FolderSuggest(this.app, tx.inputEl);
      tx.inputEl.addEventListener("blur", () => {
        if (tx.getValue().trim() === this.host.settings.folder) return;
        const raw = tx.getValue();
        void this.setFolder(raw).then((r) => {
          const bad = !r.ok && r.reason === "invalid";
          note.setText(bad ? t("settings.folder.invalid", raw.trim()) : this.host.folderLocked() ? t("settings.folder.locked") : "");
          note.toggleClass("pseu-warning", bad);
          note.toggleClass("pseu-note", !bad);
          if (!r.ok) tx.setValue(this.host.settings.folder);
        });
      });
    });
  }

  private renderPatternFile(setting: Setting): void {
    setting.setName(t("settings.patterns.name")).setDesc(t("settings.patterns.desc"));
    const status = setting.descEl.createDiv({ cls: "pseu-note" });
    const show = async (): Promise<void> => {
      const lines = patternStatusLines(await this.host.patterns());
      status.empty();
      for (const line of lines) status.createDiv({ text: line.text, cls: line.warning ? "pseu-warning" : "" });
    };
    setting.addText((tx) => {
      tx.setValue(this.host.settings.patternFile);
      tx.inputEl.setAttribute("aria-label", t("settings.patterns.name"));
      tx.inputEl.addEventListener("blur", () => {
        const raw = tx.getValue().trim();
        if (raw === this.host.settings.patternFile) { void show(); return; }
        const next = raw === "" ? "" : visibleVaultFile(raw, ".json");
        if (next === null) {
          status.setText(t("settings.patterns.invalidPath"));
          tx.setValue(this.host.settings.patternFile);
          return;
        }
        this.host.settings.patternFile = next;
        void this.host.saveSettings().then(show);
      });
    });
    void show();
  }

  /** Endpunkt- und Modellwahl und Anfrage-Werte aus dem Kit (`llm-connection`). */
  private model: LlmConnection | null = null;

  private renderModelConnection(setting: Setting): void {
    setting.setName(t("settings.model.endpoint")).setDesc(t("settings.model.endpointDesc"));
    const host = setting.settingEl.createDiv();
    this.model ??= createModelConnection(this.host.modelHost());
    this.model.renderSettings(host, { lang: getLang() === "de" ? "de" : "en" });
  }

  hide(): void {
    this.model?.hideSettings();
    super.hide();
  }

  private renderCopyMode(setting: Setting): void {
    setting.setName(t("settings.copy.name")).setDesc(t("settings.copy.desc"));
    buildSegmentedControl<CopyMode>(setting.controlEl, {
      options: [{ value: "placeholder", label: t("settings.copy.placeholder") }, { value: "as-shown", label: t("settings.copy.asShown") }],
      value: this.host.settings.copyMode,
      ariaLabel: t("settings.copy.name"),
      onChange: (v) => { void this.setControlValue("copyMode", v); },
    });
  }
}
