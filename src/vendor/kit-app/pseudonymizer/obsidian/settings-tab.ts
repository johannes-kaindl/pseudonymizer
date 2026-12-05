// vendored from obsidian-kit@0.131.0, src/apps/pseudonymizer/obsidian/settings-tab.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { PluginSettingTab, Setting, type App, type SettingDefinitionControl, type SettingDefinitionItem, type SettingDefinitionRender } from "obsidian";
import type { PseudonymizerApp } from "./app";
import { RULE_GROUPS, withFolder, type CopyMode, type RuleGroup } from "../core/settings";
import { getLang, t } from "../../../kit/i18n";
import { confirmAction, type ConfirmOptions } from "../../../kit-obsidian/confirm";
import { FolderSuggest } from "../../../kit-obsidian/folder-suggest";
import { helpSettingDefinitionFor } from "../../../kit-obsidian/help-setting";
import { buildSegmentedControl } from "../../../kit-obsidian/segmented-control";
import { statusBarSettingDefinition } from "../../../kit-obsidian/status-bar-item";

type ItemDef = SettingDefinitionRender | SettingDefinitionControl;
type GroupDef = { type: "group"; heading: string; items: ItemDef[] };

const RULE_PREFIX = "rules.";
const isRuleGroup = (x: string): x is RuleGroup => (RULE_GROUPS as readonly string[]).includes(x);

export type FolderResult = { ok: true } | { ok: false; reason: "invalid" | "declined" };

/** Was der Tab von der App braucht (`PseudonymizerApp` erfüllt es). */
export type SettingsHost = Pick<PseudonymizerApp, "plugin" | "settings" | "saveSettings" | "folderLocked">;

export class PseudonymizerSettingTab extends PluginSettingTab {
  constructor(app: App, private readonly host: SettingsHost, private readonly confirm: (opts: ConfirmOptions) => Promise<boolean> = (opts) => confirmAction(app, opts)) {
    super(app, host.plugin);
  }

  /** Deklarativ: Obsidian rendert die Definitionen selbst. Die Hilfe-Zeile (UI-STANDARD §8) ist immer das ERSTE Element. */
  getSettingDefinitions(): SettingDefinitionItem[] {
    const defs: (GroupDef | ReturnType<typeof helpSettingDefinitionFor>)[] = [
      helpSettingDefinitionFor({ repo: "pseudonymizer", lang: getLang() }),
      { type: "group", heading: t("settings.group.table"), items: [
        { name: t("settings.folder.name"), desc: t("settings.folder.desc"), render: (s) => { this.renderFolder(s); } },
      ] },
      { type: "group", heading: t("settings.group.copy"), items: [
        { name: t("settings.copy.name"), desc: t("settings.copy.desc"), render: (s) => { this.renderCopyMode(s); } },
      ] },
      { type: "group", heading: t("settings.group.display"), items: [
        statusBarSettingDefinition({
          value: this.host.settings.statusBar,
          onChange: (v) => this.setControlValue("statusBar", v),
          strings: { lang: getLang(), name: t("settings.statusBar.name"), desc: t("settings.statusBar.desc") },
        }),
      ] },
      { type: "group", heading: t("settings.group.rules"), items: RULE_GROUPS.map((g): ItemDef => ({
        name: t(`settings.rule.${g}`), desc: t(`settings.rule.${g}Desc`), control: { type: "toggle", key: RULE_PREFIX + g },
      })) },
    ];
    return defs;
  }

  /** Host-Vertrag der deklarativen Controls (nativ ab 1.13 und im Kit-Walker). */
  getControlValue(key: string): unknown {
    const s = this.host.settings;
    if (key.startsWith(RULE_PREFIX)) {
      const g = key.slice(RULE_PREFIX.length);
      return isRuleGroup(g) ? s.rules[g] : undefined;
    }
    switch (key) {
      case "statusBar": return s.statusBar;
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
    } else if (key === "statusBar") {
      s.statusBar = Boolean(value);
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
