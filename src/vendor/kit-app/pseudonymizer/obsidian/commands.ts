// vendored from obsidian-kit@0.164.4, src/apps/pseudonymizer/obsidian/commands.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { Notice, Platform, TFolder } from "obsidian";
import type { App, Command, Plugin } from "obsidian";
import { COMMANDS, commandGate, type CommandGate, type CommandId, type CommandSpec, type ViewTab } from "../core/commands";
import type { MemoryTable } from "../core/memory-table";
import type { PseudonymizerSettings } from "../core/settings";
import type { PluginState } from "../core/status";
import { t } from "../../../kit/i18n";
import type { PseudonymizerApi } from "../../../kit/pseudonymizer-source";
import { mainMarkdownView } from "../../../kit-obsidian/main-markdown-view";
import { copyCommand } from "./copy";
import type { DeviceState } from "./device";
import { lookupPlaceholderCommand, searchPlaintextCommand } from "./lookup-commands";

/** Was die Befehle vom Plugin brauchen (`PseudonymizerApp` erfüllt es). */
export interface CommandHost {
  app: App;
  settings: PseudonymizerSettings;
  device: DeviceState;
  /** Die Tabelle im Arbeitsspeicher (Nachschlagen und Suchen lesen sie). */
  memory: MemoryTable;
  /** Die Plugin-API; „Mit Klartext kopieren“ geht über `restore`, nicht an der API vorbei. */
  api: Pick<PseudonymizerApi, "restore">;
  state(): PluginState;
  openView(tab?: ViewTab): Promise<void>;
  /** Einrichten, Code eingeben und Code anzeigen (`setup.ts`); sie melden dem Nutzer selbst, was geschah. */
  runSetUp(): Promise<void>;
  runEnterCode(): Promise<void>;
  runShowCode(): Promise<void>;
  /** Person vergessen und Schlüssel ersetzen (`forget.ts`, `key-actions.ts`); sie melden dem Nutzer selbst, was geschah. */
  runForget(): Promise<void>;
  runReplaceKey(): Promise<void>;
  /** Auswahl und Notiz pseudonymisieren (`note-actions.ts`); sie melden dem Nutzer selbst, was geschah. */
  runPseudonymizeSelection(): Promise<void>;
  runPseudonymizeNote(): Promise<void>;
  /** Lauf über einen Ordner (ohne Angabe: erst wählen) oder den Vault, und die Liste der Läufe (`batch-flow.ts`). */
  runPseudonymizeFolder(folder?: string): Promise<void>;
  runPseudonymizeVault(): Promise<void>;
  /** „Nur Kennnummern“: dieselben Läufe, ohne Prüffenster; nur IBAN, Steuer-ID und Rentenversicherungsnummer werden ersetzt. */
  runReplaceIdsFolder(folder?: string): Promise<void>;
  runReplaceIdsVault(): Promise<void>;
  runRestoreRun(): Promise<void>;
  /** Import aus einem Ordner außerhalb des Vaults; ohne Namen erst das Profil wählen (`import-flow.ts`). */
  runImport(profile?: string): Promise<void>;
  /** Sagt Statusleiste und Ansicht, dass sich etwas geändert hat. */
  emitChange(): void;
}

/** Welcher Ablauf zu welchem Befehl gehört. */
const HANDLERS: Record<CommandId, (host: CommandHost) => void> = {
  "toggle-plaintext": (h) => { h.device.setShowPlaintext(!h.device.showPlaintext); h.emitChange(); },
  "open-view": (h) => { void h.openView(); },
  "pseudonymize-selection": (h) => { void h.runPseudonymizeSelection(); },
  "pseudonymize-note": (h) => { void h.runPseudonymizeNote(); },
  "search-plaintext": (h) => { void searchPlaintextCommand(h); },
  "lookup-placeholder": (h) => { void lookupPlaceholderCommand(h); },
  "copy-plaintext": (h) => { void copyCommand(h, "plaintext"); },
  "copy-placeholders": (h) => { void copyCommand(h, "placeholders"); },
  "forget-person": (h) => { void h.runForget(); },
  "show-recovery-code": (h) => { void h.runShowCode(); },
  "enter-recovery-code": (h) => { void h.runEnterCode(); },
  "replace-key": (h) => { void h.runReplaceKey(); },
  "set-up": (h) => { void h.runSetUp(); },
  "pseudonymize-folder": (h) => { void h.runPseudonymizeFolder(); },
  "pseudonymize-vault": (h) => { void h.runPseudonymizeVault(); },
  "replace-ids-folder": (h) => { void h.runReplaceIdsFolder(); },
  "replace-ids-vault": (h) => { void h.runReplaceIdsVault(); },
  "restore-run": (h) => { void h.runRestoreRun(); },
  "import-files": (h) => { void h.runImport(); },
};

function gateOf(host: CommandHost, spec: CommandSpec): CommandGate {
  // Aus der eigenen Seitenleiste zählt der Editor der Notiz, an der zuletzt gearbeitet wurde.
  const hasEditor = spec.needs === "editor" && mainMarkdownView(host.app)?.editor != null;
  return commandGate(spec, { state: host.state(), hasEditor, copyMode: host.settings.copyMode, desktop: Platform.isDesktopApp });
}

/** Führt einen Befehl aus, wenn sein Tor offen ist; sonst sagt eine Notice den Grund. Statusleiste, Ansicht und Palette gehen alle hierdurch. */
export function runCommand(host: CommandHost, id: CommandId): void {
  if (openGate(host, id)) HANDLERS[id](host);
}

/** `true`, wenn der Befehl laufen darf; sonst sagt eine Notice den Grund (auch für Wege außerhalb der Palette, etwa das Datei-Menü). */
function openGate(host: CommandHost, id: CommandId): boolean {
  const spec = COMMANDS.find((c) => c.id === id);
  if (!spec) return false;
  const gate = gateOf(host, spec);
  if (gate === "locked") new Notice(t("notice.locked"));
  else if (gate === "not-set-up") new Notice(t("notice.notSetUp"));
  return gate === "run";
}

/** Der Eintrag im Datei-Menü eines Ordners; an der Wurzel heißt er „Ganzen Vault …“. */
export function registerFolderMenu(plugin: Pick<Plugin, "registerEvent">, host: CommandHost): void {
  plugin.registerEvent(host.app.workspace.on("file-menu", (menu, file) => {
    if (!(file instanceof TFolder)) return;
    const id: CommandId = file.isRoot() ? "pseudonymize-vault" : "pseudonymize-folder";
    const spec = COMMANDS.find((c) => c.id === id);
    if (!spec) return;
    menu.addItem((item) => item.setTitle(t(spec.nameKey)).setIcon(spec.icon).onClick(() => {
      if (!openGate(host, id)) return;
      if (file.isRoot()) void host.runPseudonymizeVault();
      else void host.runPseudonymizeFolder(file.path);
    }));
  }));
}

/** Gemeinsamer Teil jedes Befehls: Symbol (damit er am Telefon erreichbar ist) und Tor. Die Palette versteckt nur, was nicht anwendbar ist (`hide`). */
function common(host: CommandHost, id: CommandId): Pick<Command, "icon" | "checkCallback"> {
  const spec = COMMANDS.find((c) => c.id === id);
  if (!spec) throw new Error(`unknown command ${id}`);
  return {
    icon: spec.icon,
    checkCallback: (checking: boolean): boolean => {
      if (checking) return gateOf(host, spec) !== "hide";
      if (gateOf(host, spec) === "hide") return false;
      runCommand(host, spec.id);
      return true;
    },
  };
}

/** Legt alle siebzehn Befehle an. Id und Namensschlüssel stehen je Befehl als Literal da, damit `tools/befehle_check.py` sie zählen kann;
 *  `tests/commands.test.ts` prüft, dass sie zu `COMMANDS` passen (Symbol und Tor kommen von dort). */
export function registerCommands(plugin: Pick<Plugin, "addCommand">, host: CommandHost): void {
  plugin.addCommand({ id: "toggle-plaintext", name: t("command.toggle-plaintext"), ...common(host, "toggle-plaintext") });
  plugin.addCommand({ id: "pseudonymize-selection", name: t("command.pseudonymize-selection"), ...common(host, "pseudonymize-selection") });
  plugin.addCommand({ id: "pseudonymize-note", name: t("command.pseudonymize-note"), ...common(host, "pseudonymize-note") });
  plugin.addCommand({ id: "search-plaintext", name: t("command.search-plaintext"), ...common(host, "search-plaintext") });
  plugin.addCommand({ id: "lookup-placeholder", name: t("command.lookup-placeholder"), ...common(host, "lookup-placeholder") });
  plugin.addCommand({ id: "copy-plaintext", name: t("command.copy-plaintext"), ...common(host, "copy-plaintext") });
  plugin.addCommand({ id: "copy-placeholders", name: t("command.copy-placeholders"), ...common(host, "copy-placeholders") });
  plugin.addCommand({ id: "forget-person", name: t("command.forget-person"), ...common(host, "forget-person") });
  plugin.addCommand({ id: "show-recovery-code", name: t("command.show-recovery-code"), ...common(host, "show-recovery-code") });
  plugin.addCommand({ id: "enter-recovery-code", name: t("command.enter-recovery-code"), ...common(host, "enter-recovery-code") });
  plugin.addCommand({ id: "replace-key", name: t("command.replace-key"), ...common(host, "replace-key") });
  plugin.addCommand({ id: "open-view", name: t("command.open-view"), ...common(host, "open-view") });
  plugin.addCommand({ id: "set-up", name: t("command.set-up"), ...common(host, "set-up") });
  plugin.addCommand({ id: "pseudonymize-folder", name: t("command.pseudonymize-folder"), ...common(host, "pseudonymize-folder") });
  plugin.addCommand({ id: "pseudonymize-vault", name: t("command.pseudonymize-vault"), ...common(host, "pseudonymize-vault") });
  plugin.addCommand({ id: "replace-ids-folder", name: t("command.replace-ids-folder"), ...common(host, "replace-ids-folder") });
  plugin.addCommand({ id: "replace-ids-vault", name: t("command.replace-ids-vault"), ...common(host, "replace-ids-vault") });
  plugin.addCommand({ id: "restore-run", name: t("command.restore-run"), ...common(host, "restore-run") });
  plugin.addCommand({ id: "import-files", name: t("command.import-files"), ...common(host, "import-files") });
}
