// vendored from obsidian-kit@0.154.0, src/apps/pseudonymizer/obsidian/settings-tab.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { PluginSettingTab, Setting, type App, type SettingDefinitionItem } from "obsidian";
import type { PseudonymizerApp } from "./app";
import { loadSettings, RULE_GROUPS, withFolder, type CopyMode, type RuleGroup } from "../core/settings";
import { lineListSettingDefinition } from "../../../kit-obsidian/line-list-setting";
import { getLang, t } from "../../../kit/i18n";
import { confirmAction, type ConfirmOptions } from "../../../kit-obsidian/confirm";
import { FolderSuggest } from "../../../kit-obsidian/folder-suggest";
import { installSettingsOverviewRefresh, settingsOverviewDefinitions, type SettingsArea } from "../../../kit-obsidian/settings-overview";
import { buildSegmentedControl } from "../../../kit-obsidian/segmented-control";
import { statusBarSettingDefinition } from "../../../kit-obsidian/status-bar-item";

const RULE_PREFIX = "rules.";
const isRuleGroup = (x: string): x is RuleGroup => (RULE_GROUPS as readonly string[]).includes(x);

export type FolderResult = { ok: true } | { ok: false; reason: "invalid" | "declined" };

/** Was der Tab von der App braucht (`PseudonymizerApp` erfüllt es). */
export type SettingsHost = Pick<PseudonymizerApp, "plugin" | "settings" | "saveSettings" | "folderLocked">;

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
        items: RULE_GROUPS.map((g): SettingDefinitionItem => ({
          name: t(`settings.rule.${g}`), desc: t(`settings.rule.${g}Desc`), control: { type: "toggle", key: RULE_PREFIX + g },
        })),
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

  /** Host-Vertrag der deklarativen Controls (nativ ab 1.13 und im Kit-Walker). */
  getControlValue(key: string): unknown {
    const s = this.host.settings;
    if (key.startsWith(RULE_PREFIX)) {
      const g = key.slice(RULE_PREFIX.length);
      return isRuleGroup(g) ? s.rules[g] : undefined;
    }
    switch (key) {
      case "showStatusBar": return s.showStatusBar;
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
