// vendored from obsidian-kit@0.173.0, src/apps/pseudonymizer/obsidian/app.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Die Verdrahtung der App (Welle 42, aus pseudonymizer@0.2.1 `src/main.ts` gehoben): alles, was früher an der Plugin-Klasse stand, steht an `PseudonymizerApp`; `mountPseudonymizer` (../index) legt die bisherige Naht ans
// Plugin-Objekt (API v1, Einstellungen, Tabelle, Befehle), damit Nachbar-Plugins, GUI-Smoke und Tests sie unverändert finden.
// Regel: `reloadSettings` speichert nicht; das vereinigte Import-Register steht bis zum nächsten eigenen Speichern nur im Speicher.
import { EMPTY_FILE_FILTER } from "../../../kit/file-filter";
import { noteName } from "../../../kit/rel-path";
import { selectSources, type SourceRules } from "../core/batch-source";
import { createTypingIds } from "./typing-ids";
import { createSignal } from "../../../kit/typed-emitter";
import { Notice, Platform, parseYaml } from "obsidian";
import type { Plugin } from "obsidian";
import { createApi } from "../core/api";
import type { Engine } from "../core/engine";
import type { PluginState } from "../core/status";
import type { CommandId, ViewTab } from "../core/commands";
import { VIEW_TYPE_PSEUDONYMIZER } from "../core/commands";
import { DEVICE_KEY_PREFIX } from "../core/constants";
import { buildDevicesModel, type DevicesModel } from "../core/devices-view";
import { listPersons } from "../core/forget-plan";
import { MemoryTable } from "../core/memory-table";
import { adoptRenamedKey } from "../../../kit/settings";
import { isRecord } from "../../../kit/is-record";
import { loadSettings, mergeImported, withImported, type PseudonymizerSettings } from "../core/settings";
import { createPatternLoader, type PatternLoader } from "./pattern-file";
import { pickLang, t } from "../../../kit/i18n";
import { visibleVaultPath } from "../../../kit/visible-path";
import { readObsidianLanguage } from "../../../kit-obsidian/plugin-language";
import { createDeviceFiles, defaultDeviceFilePorts, loadOrCreateDeviceId } from "../../../kit-obsidian/device-files";
import { obsidianSecretStore } from "../../../kit-obsidian/secrets";
import { saveDataChecked } from "../../../kit-obsidian/save-checked";
import { openMainView } from "../../../kit-obsidian/sidebar-view";
import { waitingPseudonymizer, type PseudonymizerApi } from "../../../kit/pseudonymizer-source";
import { PseudonymizerEngine, scopedPort } from "./engine";
import { createReviewFn, KIND_KEY } from "./review-modal";
import { obsidianBatchPorts } from "./batch-ports";
import { createModelAsk, type ModelHost } from "./model-client";
import { heldCheck, idsOnlyHostOf, type BatchHost } from "./batch-run";
import { createRunSeal, type ImportProtocol, type RunStore } from "./batch-undo";
import { obsidianImportUi, runImportFlow, type ImportUi } from "./import-flow";
import { obsidianImportPorts } from "./import-ports";
import { forgetRestored, IMPORT_ORIGIN, removeImportFolders, type ImportHost, type ImportMemory } from "./import-run";
import type { ImportProfile } from "../core/settings";
import { actionNotice } from "../../../kit-obsidian/action-notice";
import { pickItem } from "../../../kit-obsidian/pick-note";
import { listRuns, type RunInfo } from "../../../kit-obsidian/run-snapshot";
import { pseudonymizePort } from "../../../kit-obsidian/pseudonymizer-batch";
import { pickFolder } from "../../../kit-obsidian/pick-note";
import { mountRunList, openRunList, type RunListHandle, type RunListOptions } from "../../../kit-obsidian/snapshot-browser";
import { linksFollowMoves } from "../../../kit-obsidian/link-update-setting";
import { obsidianBatchUi, runBatchFlow, type BatchUi } from "./batch-flow";
import { cliStateWithoutLeaks, pseudonymizerCliActions } from "./cli";
import { registerCliActions } from "../../../kit-obsidian/cli-actions";
import { registerCommands, registerFolderMenu, runCommand } from "./commands";
import { createDeviceState, type DeviceState } from "./device";
import { createVaultKeyStore, type VaultKeyStore } from "./vault-key-store";
import { runForget } from "./forget";
import { createPersonsApi, type PersonsApi } from "./persons-actions";
import { createPersonsUi } from "./persons-ui";
import { runRemoveDevice, runReplaceKey, type KeyActionsHost } from "./key-actions";
import { createKeyActionsUi } from "./key-actions-ui";
import { pseudonymizeNote, pseudonymizeSelection, type NoteHost } from "./note-actions";
import { noteHostPorts } from "./note-actions-ui";
import { runEnterCode, runSetUp, runShowCode, type SetupHost } from "./setup";
import { createSetupUi } from "./setup-ui";
import { createTableStore, type FileProblem, type TableStore } from "./table-store";
import { createPluginStatusBar, type PluginStatusBar } from "./status-bar";
import { registerCopyHandlers } from "./copy";
import { setUpReading, swapOptions, type ReadingHandle } from "./reading";
import { setUpLivePreview } from "./live-preview";
import { PseudonymizerView } from "./view";
import { PseudonymizerSettingTab } from "./settings-tab";

/** Auffrischen spätestens jede Minute (Spec 8.2: eine Marke, die per Sync ankommt, wirkt binnen einer Minute). */
const REFRESH_MS = 60_000;
/** Endung der Gerätedatei (Etappe 0: Obsidian führt `.pseudo` als Datei wie `.md`). */
const DEVICE_FILE_EXTENSION = ".pseudo";

/** Eine Meldung je Problem, ohne Inhalt: Art und Name der Datei (die Geräte-ID), nie ein Wert aus der Tabelle (Spec 11.3). */
function announceProblem(p: FileProblem): void {
  const name = p.deviceId ?? p.path;
  switch (p.kind) {
    case "newer-format": new Notice(t("notice.file.newer", name)); break;
    case "own-set-aside": new Notice(t("notice.file.setAside")); break;
    case "write-failed": new Notice(t("notice.file.writeFailed")); break;
    case "key-write-failed": new Notice(t("notice.file.keyFailed")); break;
    default: new Notice(t("notice.file.unreadable", name));
  }
}

/** Wie ein Lauf in der Liste heißt. Ein Import nennt aus seinem Protokoll nur Zahlen. */
export function runLabel(run: RunInfo): string {
  const protocol = run.manifest.origin === IMPORT_ORIGIN ? (run.manifest.meta?.import as ImportProtocol | undefined) : undefined;
  if (protocol === undefined) return t("modal.runs.origin");
  const kinds = Object.entries(protocol.kinds).map(([kind, n]) => `${kind in KIND_KEY ? t(KIND_KEY[kind as keyof typeof KIND_KEY]) : kind} ${n}`).join(", ");
  return t("modal.runs.import", protocol.files, protocol.targets.length, kinds === "" ? t("modal.runs.import.none") : kinds);
}

export class PseudonymizerApp {
  constructor(readonly plugin: Plugin) {}

  get app(): Plugin["app"] { return this.plugin.app; }

  settings: PseudonymizerSettings = loadSettings(null);
  private patternLoader: PatternLoader | null = null;
  /** Die eigenen Muster, geprüft (`pattern-file.ts`); `null` ohne Muster-Datei. */
  patterns(): ReturnType<PatternLoader> { return (this.patternLoader ??= createPatternLoader(this.app, () => this.settings.patternFile))(); }
  device!: DeviceState;
  /** Öffentliche Plugin-API v1 (`app.plugins.plugins.pseudonymizer.api`). */
  api!: PseudonymizerApi;
  /** Die Tabelle im Arbeitsspeicher; die Gerätedateien füllen sie ab Aufgabe 11, bis dahin bleibt sie leer (`not-set-up`). */
  readonly memory = new MemoryTable();
  /** Die Maschine hinter der API (Aufgabe 9: zurücksetzen und erkennen; Aufgabe 11 öffnet und schreibt, Aufgabe 13 pseudonymisiert). */
  engine: Engine = new PseudonymizerEngine(this.memory, () => this.tableStore, { rules: () => this.settings.rules, autoIds: () => this.settings.replaceIds, patterns: () => this.patterns(), review: (candidates, ctx) => createReviewFn(this.app)(candidates, ctx) });
  /** Öffnet, vereinigt und schreibt die Gerätedateien (Aufgabe 11); `null`, solange sich keine Geräte-ID festhalten lässt. */
  tableStore: TableStore | null = null;
  /** Der Schlüssel dieses Geräts im Schlüsselbund; angelegt beim Laden. */
  keys!: VaultKeyStore;
  private deviceId = "";
  private settingTab: PseudonymizerSettingTab | null = null;
  private stopWatching: (() => void) | null = null;
  private tablesFolder: string | null = null;
  /** Der Tabellen-Ordner aus einem fremden Stand, dem dieses Gerät noch nicht folgt (im eigenen liegen noch Gerätedateien). Bis dahin steht er beim Speichern in data.json. */
  private pendingFolder: string | null = null;
  private statusBar: PluginStatusBar | null = null;
  /** Die Lesesicht: Postprozessor und Auffrischen (Aufgabe 16); `setUpLivePreview` hängt die Live Preview über `onRefresh` an (Aufgabe 17). */
  reading!: ReadingHandle;
  /** Die Schnittstelle dieses Geräts ohne den Aufschub beim Start (`openingApi`). */
  private ownApi!: PseudonymizerApi;
  /** Die Gerätedateien sind seit dem Start einmal gelesen. */
  private tablesRead = false;
  private readonly changes = createSignal({ onListenerError: () => undefined });

  /** Aufrufort: `mountPseudonymizer` aus `onload`; die Sprache ist dort schon gesetzt. */
  async load(): Promise<void> {
    const stored: unknown = await this.plugin.loadData();
    // D3: `statusBar` heißt jetzt `showStatusBar`; einmal übernehmen und speichern, ein schon gespeicherter neuer Wert gewinnt.
    const renamed = adoptRenamedKey(stored, "statusBar", "showStatusBar");
    this.settings = loadSettings(stored);
    this.device = createDeviceState(this.app);
    this.keys = createVaultKeyStore({
      secrets: obsidianSecretStore(this.app),
      device: this.device,
      salt: () => this.settings.vaultSalt,
      setSalt: (salt) => { this.settings.vaultSalt = salt; },
      // Scheitert es, nimmt `keys` das Salz im Speicher zurück; das nächste Auffrischen versucht es wieder.
      saveSalt: () => { const salt = this.settings.vaultSalt; return this.persistChecked((stored) => stored.vaultSalt === salt); },
    });
    await this.stayInUsedFolder(isRecord(stored) && typeof stored.folder === "string" ? visibleVaultPath(stored.folder) : null);
    if (renamed) await this.persistSettings();
    this.ownApi = createApi(() => this.engine, () => this.device.showPlaintext);
    this.api = this.openingApi();
    this.plugin.registerView(VIEW_TYPE_PSEUDONYMIZER, (leaf) => new PseudonymizerView(leaf, {
      state: () => this.state(),
      run: (id) => { this.run(id); },
      onChange: (cb) => this.onChange(cb),
      lockReason: () => this.memory.reason(),
      folder: () => this.settings.folder,
      devices: () => this.devicesModel(),
      deviceName: () => this.device.deviceName,
      setDeviceName: (name) => { this.setDeviceName(name); },
      removeDevice: (deviceId) => { void this.runRemoveDevice(deviceId); },
      persons: this.persons(),
      mountRuns: (parent) => this.mountRuns(parent),
      importProfiles: () => this.importProfileNames(),
      runImport: (name) => { void this.runImport(name); },
    }));
    registerCommands(this.plugin, this);
    registerFolderMenu(this.plugin, this);
    this.watchTyping();
    this.registerCli();
    // Einblenden in der Lesesicht und Kopieren (Spec 8.6): ein Postprozessor, ein Kopier-Handler je Fenster, Auffrischen bei jeder Änderung von Schalter, Zustand und Tabelle.
    const swap = swapOptions(this.memory, () => this.device.showPlaintext);
    this.reading = setUpReading(this.plugin, { app: this.app, options: swap, onChange: (cb) => this.onChange(cb) });
    registerCopyHandlers(this.plugin, this.app, { options: swap, copyMode: () => this.settings.copyMode });
    // Einblenden in Live Preview (Aufgabe 17): dieselben Optionen; das Auffrischen der Lesesicht zeichnet auch die Editoren neu (Kit-Kopf, B4).
    setUpLivePreview(this.plugin, this.reading, { app: this.app, options: swap, copyMode: () => this.settings.copyMode });
    this.settingTab = new PseudonymizerSettingTab(this.app, this);
    this.plugin.addSettingTab(this.settingTab);
    this.statusBar = createPluginStatusBar({
      plugin: this.plugin,
      visible: this.settings.showStatusBar,
      state: () => this.state(),
      showPlaintext: () => this.device.showPlaintext,
      run: (id) => { this.run(id); },
      onChange: (cb) => this.onChange(cb),
    });
    // Auffrischen: bei jedem Ereignis für eine Datei im Ordner (Watcher des Kits) und spätestens jede Minute über alle Dateien. Gemessen 2026-11-19 (Obsidian 1.15.1):
    // `.pseudo` ist ein TFile wie `.md`, create/modify/rename/delete feuern auch beim Schreiben von außen; ein Umbenennen von außen kommt als create plus delete.
    this.plugin.registerInterval(window.setInterval(() => { void this.refreshTables(); }, REFRESH_MS));
    this.app.workspace.onLayoutReady(() => { this.startTables(); });
  }

  /** Beim Start gilt für ein eingerichtetes Gerät dieselbe Regel wie bei einem fremden Stand zur Laufzeit (`reloadSettings`): data.json nennt vielleicht schon den neuen Ordner (`stored`, `null`: keinen
   *  gültigen), die Dateien liegen noch im zuletzt benutzten. Dann bleibt es dort und merkt den anderen. */
  private async stayInUsedFolder(stored: string | null): Promise<void> {
    const used = this.device.tablesFolder;
    if (used === null || used === this.settings.folder || !this.folderLocked()) return;
    // Ohne gültigen Ordner in data.json stünde hier nur die Vorgabe: dann gilt der benutzte.
    if (stored !== null && !(await this.mustStay(used, stored))) return;
    this.settings.folder = used;
    this.pendingFolder = stored;
  }

  /** Was nie Teil eines Laufs ist (auch nicht beim Tippen und in der Prüfung am CLI). */
  private sourceRules(): SourceRules {
    return { tableFolder: this.settings.folder, configDir: this.app.vault.configDir, omitFolders: this.settings.omitFolders };
  }

  /** „Kennnummern ohne Rückfrage ersetzen“ beim Tippen (`typing-ids.ts`). */
  private watchTyping(): void {
    const typing = createTypingIds({
      enabled: () => this.settings.replaceIds,
      ready: () => this.memory.table() !== null,
      busy: () => this.batchBusy,
      ports: () => noteHostPorts(this.app).ports(),
      excluded: (path) => selectSources([{ path, tags: [], frontmatter: {} }], EMPTY_FILE_FILTER, this.sourceRules()).paths.length === 0,
      engine: { transform: (req, scope) => this.engine.transform(req, scope) },
      parseYaml: (yaml) => parseYaml(yaml) as unknown,
      changed: () => { this.emitChange(); },
      exists: (path) => this.app.vault.getAbstractFileByPath(path) !== null,
      stays: (path) => { new Notice(t("notice.typing.open", noteName(path)), 10_000); },
    });
    this.plugin.registerEvent(this.app.workspace.on("editor-change", (editor, info) => { typing.onChange(editor, info); }));
    this.plugin.register(() => { typing.stop(); });
  }

  /** Die Befehle am Obsidian-CLI (`pseudonymizer:status` und die Aktionen aus `obsidian/cli.ts`); auf einer App ohne die Schnittstelle meldet die Kit-Hilfe nichts an. */
  private registerCli(): void {
    const actions = pseudonymizerCliActions({
      notes: noteHostPorts(this.app),
      containsPlaceholder: (text) => this.api.containsPlaceholder(text),
      desktop: () => Platform.isDesktopApp,
      profiles: () => this.settings.importProfiles,
      importHost: () => this.importHost(),
      busy: () => this.batchBusy,
      idSources: () => ({ files: obsidianBatchPorts(this.app).files(), rules: this.sourceRules() }),
      announceImport: (name) => { this.announceImport(name); },
    });
    registerCliActions(this.plugin, actions, {
      state: cliStateWithoutLeaks(() => {
        const table = this.memory.table();
        return {
          devices: this.devicesModel(),
          settings: this.settings,
          showPlaintext: this.device.showPlaintext,
          entries: table === null ? null : listPersons(table, this.memory.language()).length,
        };
      }),
    });
  }

  unload(): void {
    this.reading?.dispose();   // der Start kann noch laufen, wenn das Plugin abgeschaltet wird
    this.stopWatching?.();
    this.stopWatching = null;
    this.tableStore = null;
    this.statusBar?.dispose();
    this.statusBar = null;
    this.changes.clear();
  }

  /** Zustand für Statusleiste, Ansicht und Befehle: immer über die API, die nie wirft. */
  state(): PluginState {
    return this.ownApi.status().state;
  }

  /** Was andere Plugins sehen. Bis die Gerätedateien einmal gelesen sind, ist die Tabelle leer und der Zustand „nicht eingerichtet“, und „Wenn verfügbar“ schriebe Klartext. Liegt hier ein Schlüssel, ist das Gerät eingerichtet:
   *  dann wartet der Aufrufer, wie im Warten auf die Einstellungen. */
  private openingApi(): PseudonymizerApi {
    const own = this.ownApi;
    const opening = waitingPseudonymizer(() => t("api.opening"));
    const now = (): PseudonymizerApi => (!this.tablesRead && own.status().state === "not-set-up" && this.folderLocked() ? opening : own);
    return {
      version: own.version,
      status: () => now().status(),
      transform: (req) => now().transform(req),
      restore: (text, opts) => now().restore(text, opts),
      containsPlaceholder: (text) => own.containsPlaceholder(text),
    };
  }

  /** Führt einen Befehl aus, wie die Palette es täte (Statusleiste und Ansicht rufen das). */
  run(id: CommandId): void {
    runCommand(this, id);
  }

  /** Meldet sich für Änderungen von Zustand oder Schalter an; die Rückgabe meldet wieder ab. */
  onChange(cb: () => void): () => void {
    return this.changes.on(cb);
  }

  emitChange(): void {
    this.changes.emit();
  }

  /** Öffnet die eine Ansicht (legt sie an, wenn es sie noch nicht gibt) und wählt den Reiter. */
  async openView(tab: ViewTab = "persons"): Promise<void> {
    const leaf = await openMainView(this.app.workspace, VIEW_TYPE_PSEUDONYMIZER);
    if (leaf?.view instanceof PseudonymizerView) leaf.view.showTab(tab);
  }

  /** Legt den Baustein der Gerätedateien für den Ordner aus den Einstellungen an und liest zum ersten Mal. Ein Ordner, der nicht passt, ist kein Fehler: dann ist die Tabelle dort nicht da (`locked`/`table-missing`). */
  private startTables(): void {
    this.stopWatching?.();
    this.stopWatching = null;
    this.tableStore = null;
    this.tablesFolder = this.settings.folder;
    this.device.setTablesFolder(this.settings.folder);
    const deviceId = loadOrCreateDeviceId(this.app, `${DEVICE_KEY_PREFIX}device-id`);
    if (deviceId === null) {
      this.memory.lock("storage-failed");
      this.emitChange();
      return;
    }
    this.deviceId = deviceId;
    const ports = defaultDeviceFilePorts(this.app);
    const folder = this.settings.folder;
    const files = createDeviceFiles({ folder, extension: DEVICE_FILE_EXTENSION, deviceId, ports });
    const store = createTableStore({
      files,
      closingFiles: (id) => createDeviceFiles({ folder, extension: DEVICE_FILE_EXTENSION, deviceId: id, ports }),
      keys: this.keys,
      memory: this.memory,
      deviceName: () => this.device.deviceName,
      // Ein Umzug läuft Datei für Datei: schriebe dieses Gerät seine verschwundene Datei neu in den alten Ordner, würde er nie leer.
      holdOwnFile: () => this.pendingFolder !== null,
      replacePending: { read: () => this.device.replacePending, write: (chainId) => { this.device.setReplacePending(chainId); } },
      defaultLanguage: () => this.defaultPlaceholderLanguage(),
      onProblem: (p) => { announceProblem(p); },
    });
    // Vor jedem Schreiben erst folgen, wenn der Umzug schon da ist: sonst entstünde die eigene Datei im alten Ordner neu und hielte das Gerät dort.
    const following: TableStore = {
      ...store,
      persist: async (change) => {
        await this.followPendingFolder();
        const current = this.tableStore;
        return current !== null && current !== following ? current.persist(change) : store.persist(change);
      },
    };
    this.tableStore = following;
    this.stopWatching = store.watch(() => { this.emitChange(); });
    void this.refreshTables();
  }

  /** Liest die Gerätedateien neu (Zeitgeber, Start, Ordnerwechsel) und meldet die Änderung des Zustands. Vorher folgt ein Gerät dem gemerkten Umzug, sobald im eigenen Ordner nichts mehr liegt. */
  async refreshTables(): Promise<void> {
    if (await this.followPendingFolder()) return;
    const store = this.tableStore;
    if (store === null) return;
    try { await store.refresh(); } finally { this.tablesRead = true; }
    // Der Schlüssel hat die Tabelle geöffnet: erst jetzt zieht er unter die Kennung dieses Vaults um. Scheitert das, bleibt er, wo er ist.
    if (this.state() === "ready") await this.keys.settle().catch(() => undefined);
    this.emitChange();
  }

  /** Übernimmt den gemerkten fremden Ordner, wenn er jetzt darf; `startTables` liest dann neu (und ruft `refreshTables`, das nichts mehr gemerkt findet). */
  private async followPendingFolder(): Promise<boolean> {
    const pending = this.pendingFolder;
    if (pending === null || (await this.mustStay(this.settings.folder, pending)) || this.pendingFolder !== pending) return false;
    this.settings.folder = pending;
    this.pendingFolder = null;
    this.startTables();
    this.settingTab?.update();
    return true;
  }

  /** data.json kam von außen (Sync): derselbe Prüfweg wie beim Start, ohne zu speichern. */
  async reloadSettings(data: Record<string, unknown>): Promise<void> {
    adoptRenamedKey(data, "statusBar", "showStatusBar");
    const next = loadSettings(data);
    // Ein Stand ohne Salz (ältere Fassung auf dem anderen Gerät) nimmt das eigene nicht weg.
    if (next.vaultSalt === "") next.vaultSalt = this.settings.vaultSalt;
    // Einem fehlenden oder ungültigen Ordner nie folgen: `loadSettings` setzte sonst die Vorgabe.
    const remote = typeof data.folder === "string" ? visibleVaultPath(data.folder) : null;
    if (remote === null) next.folder = this.settings.folder;
    else if (remote === this.settings.folder) this.pendingFolder = null;
    else if (this.folderLocked()) {
      // Ein eingerichtetes Gerät behält seinen Tabellen-Ordner, solange dort Gerätedateien liegen: ein fremder Wert begänne die Tabellen neu. Gemerkt wird er vor dem Prüfen, damit ein Speichern dazwischen ihn stehen lässt.
      this.pendingFolder = remote;
      const before = JSON.stringify(this.settings);
      const keep = await this.mustStay(this.settings.folder, remote);
      // Hat der Nutzer während des Prüfens etwas geändert, gilt sein Stand: neu einlesen.
      if (JSON.stringify(this.settings) !== before) {
        const stored: unknown = await this.plugin.loadData();
        if (isRecord(stored)) await this.reloadSettings(stored);
        return;
      }
      if (keep) next.folder = this.settings.folder;
      else this.pendingFolder = null;
    } else this.pendingFolder = null;
    // Das Import-Register steht neben den Einstellungen: ein älterer Stand vergisst keinen Import dieses Geräts (sonst entstünden Doppel) und hebt kein „Zurückholen“ oder „Vergessen“ auf.
    next.importProfiles = next.importProfiles.map((profile) => {
      const own = this.settings.importProfiles.find((p) => p.name === profile.name);
      return own === undefined ? profile : mergeImported(profile, own);
    });
    this.settings = next;
    if (this.tablesFolder !== null && this.tablesFolder !== this.settings.folder) this.startTables();
    this.statusBar?.item.setVisible(this.settings.showStatusBar);
    this.emitChange();
    this.settingTab?.update();
  }

  /** Ob das Gerät im benutzten Ordner bleibt statt dem neuen zu folgen: solange dort Gerätedateien liegen. Ausnahme: die EIGENE Datei fehlt dort und liegt schon im neuen; dann ist der Umzug für dieses
   *  Gerät geschehen, was noch zurückliegt (fremde Dateien, Konfliktkopien) hält es nicht. Lässt sich das nicht prüfen, bleibt es. */
  private async mustStay(used: string, next: string): Promise<boolean> {
    if (!(await this.hasDeviceFiles(used))) return false;
    const deviceId = loadOrCreateDeviceId(this.app, `${DEVICE_KEY_PREFIX}device-id`);
    if (deviceId === null) return true;
    const ownPathIn = (folder: string): string => createDeviceFiles({ folder, extension: DEVICE_FILE_EXTENSION, deviceId, ports: defaultDeviceFilePorts(this.app) }).ownPath;
    const exists = (path: string): Promise<boolean> => this.app.vault.adapter.exists(path);
    const own = ownPathIn(used);
    try {
      // Beim Schreiben heißt die eigene Datei kurz `.prev` (replaceFileSafely); der Name wird nach `.prev` noch einmal geprüft, sonst bliebe zwischen den Prüfungen eine Lücke.
      return (await exists(own)) || (await exists(`${own}.prev`)) || (await exists(own)) || !(await exists(ownPathIn(next)));
    } catch {
      return true;
    }
  }

  /** Der Ordner aus einem fremden Stand, auf dessen Dateien dieses Gerät noch wartet (für den Hinweis in den Einstellungen), sonst `null`. */
  waitingFolder(): string | null { return this.pendingFolder; }

  /** Ob im Ordner eine Gerätedatei liegt. Lässt er sich nicht lesen, gilt ja (der Ordner bleibt). */
  private async hasDeviceFiles(folder: string): Promise<boolean> {
    try {
      const { adapter } = this.app.vault;
      if (!(await adapter.exists(folder))) return false;
      return (await adapter.list(folder)).files.some((f) => f.endsWith(DEVICE_FILE_EXTENSION));
    } catch {
      return true;
    }
  }

  async saveSettings(): Promise<void> {
    // Hat der Nutzer den Ordner selbst gewählt, ist ein gemerkter fremder überholt.
    const moved = this.tablesFolder !== null && this.tablesFolder !== this.settings.folder;
    if (moved) {
      this.pendingFolder = null;
      // Vor dem Speichern: ein Abbruch danach holte beim nächsten Start sonst den alten Ordner zurück.
      this.device.setTablesFolder(this.settings.folder);
    }
    await this.persistSettings();
    if (moved) this.startTables();
    this.statusBar?.item.setVisible(this.settings.showStatusBar);
    this.emitChange();
  }

  /** Der eine Schreibweg nach data.json: solange ein fremder Ordner gemerkt ist, steht er dort, nicht der eigene. */
  private async persistSettings(): Promise<void> {
    await this.plugin.saveData(this.toStore());
  }

  private toStore(): PseudonymizerSettings { return this.pendingFolder === null ? this.settings : { ...this.settings, folder: this.pendingFolder }; }

  /** Speichert und wirft, wenn es danach nicht in data.json steht: `saveData` endet bei einem Schreibfehler ohne Fehler. `kept` entscheidet, wenn dort ein anderer Stand liegt, etwa weil gleich danach jemand anders gespeichert hat. */
  private async persistChecked(kept: (stored: Record<string, unknown>) => boolean): Promise<void> {
    const saved = await saveDataChecked(this.plugin, () => this.toStore());
    if (saved.ok || (saved.reason === "changed-outside" && isRecord(saved.found) && kept(saved.found))) return;
    throw new Error("data.json did not keep the settings");
  }

  /** Ob der Ordner der Tabelle nicht mehr frei änderbar ist, weil dieses Gerät eingerichtet ist: ein Schlüssel liegt im Schlüsselbund (auch ein beschädigter und auch dann,
   *  wenn der Ordner gerade nichts hergibt; dann ist der Ordner ja der Ausweg). Ohne Schlüssel ist der Ordner frei. */
  folderLocked(): boolean {
    return this.keys.read() !== null;
  }

  /** Sprache der Platzhalter, wenn noch keine Gerätedatei eine nennt: nach der Sprache von Obsidian. */
  private defaultPlaceholderLanguage(): "de" | "en" {
    return pickLang(readObsidianLanguage());
  }

  /** Das Modell für den Reiter „Geräte und Schlüssel“. */
  devicesModel(): DevicesModel {
    return buildDevicesModel({
      state: this.state(),
      reason: this.memory.reason(),
      stand: this.memory.stand(),
      devices: this.memory.devices(),
      ownDeviceId: this.deviceId,
      problems: this.tableStore?.problems() ?? [],
      codeStand: this.memory.codeStand(),
      table: this.memory.table(),
    });
  }

  /** Speichert den Gerätenamen und schreibt ihn sofort in die eigene Gerätedatei (gesperrt oder nicht eingerichtet wird nichts geschrieben; der Name gilt dann ab dem nächsten Schreiben). */
  private setDeviceName(name: string): void {
    this.device.setDeviceName(name);
    void (this.tableStore?.persist() ?? Promise.resolve()).then(() => { this.emitChange(); });
  }

  /** Die Abläufe für Einrichten, Code eingeben und Code anzeigen brauchen den Baustein der Gerätedateien; ohne ihn (keine Geräte-ID) sagt eine Meldung, dass es nicht geht. */
  private setupHost(): SetupHost | null {
    const store = this.tableStore;
    if (store === null) { new Notice(t("notice.failed")); return null; }
    return {
      store,
      memory: this.memory,
      keys: this.keys,
      ui: createSetupUi(this.app, () => this.settings.folder),
      folder: () => this.settings.folder,
      defaultLanguage: () => this.defaultPlaceholderLanguage(),
      changed: () => { this.emitChange(); },
    };
  }

  /** Die Abläufe Vergessen, Schlüssel ersetzen und Gerät entfernen brauchen ebenfalls den Baustein der Gerätedateien. */
  private keyActionsHost(): KeyActionsHost | null {
    const store = this.tableStore;
    if (store === null) { new Notice(t("notice.failed")); return null; }
    return { store, memory: this.memory, ownDeviceId: () => this.deviceId, ui: createKeyActionsUi(this.app), changed: () => { this.emitChange(); } };
  }

  /** Die Handlungen der Ansicht Personen und Ausnahmen: Schreiben über `persist` des Bausteins der Gerätedateien (dieselbe Warteschlange wie `engine.persist`), Vergessen über den vorhandenen Ablauf. */
  private persons(): PersonsApi {
    return createPersonsApi({
      memory: this.memory,
      persist: (change) => this.tableStore?.persist(change) ?? Promise.resolve({ error: "not-ready" }),
      forget: async (id) => { const h = this.keyActionsHost(); if (h !== null) await runForget(h, id); },
      ui: createPersonsUi(this.app),
      changed: () => { this.emitChange(); },
    });
  }

  /** Die Befehle für Auswahl und Notiz: Schreiben der Tabelle über den Baustein der Gerätedateien (Warteschlange), die Notiz über die Schreib-Ports des Kits. */
  private noteHost(): NoteHost {
    return {
      memory: this.memory,
      api: this.api,
      persist: (change) => this.tableStore?.persist(change) ?? Promise.resolve({ error: "not-ready" }),
      heldCheck: (path) => heldCheck({ port: scopedPort(this.engine, { readOnly: true }, () => t("notice.failed")) }, path),
      changed: () => { this.emitChange(); },
      ...noteHostPorts(this.app),
    };
  }

  /** Die versiegelten Läufe dieses Geräts (Liste, Zurückholen, Verwerfen; `batch-undo.ts`). */
  runStore(): RunStore {
    return { app: this.app, pluginId: this.plugin.manifest.id, seal: createRunSeal({ memory: this.memory, keys: this.keys, deviceId: () => this.deviceId }) };
  }

  /** Was ein Ordner- oder Vault-Lauf braucht (`batch-run.ts`). */
  batchHost(): BatchHost {
    return {
      ...this.runStore(),
      memory: this.memory,
      port: pseudonymizePort(this.app, "required"),
      // Die Prüfung auf Reste liest nur, in jedem Lauf: sonst schriebe sie mit „Kennnummern ohne Rückfrage“ in die Tabelle.
      checkPort: scopedPort(this.engine, { readOnly: true }, () => t("notice.failed")),
      marking: (marks) => ({ port: scopedPort(this.engine, { marks }, () => t("notice.failed")), checkPort: scopedPort(this.engine, { readOnly: true, marks }, () => t("notice.failed")) }),
      persist: (change) => this.tableStore?.persist(change) ?? Promise.resolve({ error: "not-ready" }),
      rules: () => this.settings.rules,
      autoIds: () => this.settings.replaceIds,
      patterns: () => this.patterns(),
      ...(this.settings.modelCheck ? { model: { ask: createModelAsk(this.modelHost()) } } : {}),
      sources: () => this.sourceRules(),
      ports: obsidianBatchPorts(this.app),
      changed: () => { this.emitChange(); },
    };
  }

  modelHost(): ModelHost {
    return { app: this.app, pluginId: this.plugin.manifest.id, settings: () => this.settings, save: () => this.saveSettings() };
  }

  private idsOnlyHost(): BatchHost {
    return idsOnlyHostOf(this.batchHost(), this.engine, () => t("notice.failed"));
  }

  /** Ein Lauf zur Zeit: ein zweiter Aufruf während eines Laufs (auch während seiner Fenster) sagt das und tut nichts. */
  private batchBusy = false;
  /** Die Fenster und Meldungen des Laufs; nur für Tests austauschbar. */
  batchUi: BatchUi | null = null;

  private async runBatch(folder: string, idsOnly = false): Promise<void> {
    if (this.batchBusy) { new Notice(t("batch.busy")); return; }
    this.batchBusy = true;
    try {
      const ui = this.batchUi ?? obsidianBatchUi(this.app);
      const filter = await ui.filter(folder);
      if (filter !== null) await runBatchFlow(idsOnly ? this.idsOnlyHost() : this.batchHost(), filter, ui, () => { void this.runRestoreRun(); }, idsOnly);
    } finally {
      this.batchBusy = false;
    }
  }

  /** Die Ordnerwahl ohne den Ordner der Tabelle. */
  private async chooseFolder(): Promise<string | undefined> {
    const table = this.settings.folder;
    return (await pickFolder(this.app, { strings: { lang: pickLang(readObsidianLanguage()) }, filter: (f) => f.path !== table && !f.path.startsWith(`${table}/`) }))?.path;
  }

  async runPseudonymizeFolder(folder?: string): Promise<void> {
    const path = folder ?? (await this.chooseFolder());
    if (path !== undefined) await this.runBatch(path);
  }

  async runPseudonymizeVault(): Promise<void> { await this.runBatch(""); }

  /** „Nur Kennnummern“ über einen Ordner (ohne Angabe: erst wählen) oder den Vault: ersetzt IBAN, Steuer-ID und Rentenversicherungsnummer mit gültiger Prüfziffer ohne Prüffenster, alles andere bleibt stehen. */
  async runReplaceIdsFolder(folder?: string): Promise<void> {
    const path = folder ?? (await this.chooseFolder());
    if (path !== undefined) await this.runBatch(path, true);
  }

  async runReplaceIdsVault(): Promise<void> { await this.runBatch("", true); }

  /** Was Fenster und Reiter an der Liste der Läufe gemeinsam haben. */
  private runListOptions(): RunListOptions {
    const store = this.runStore();
    const lang = pickLang(readObsidianLanguage());
    return {
      pluginId: store.pluginId,
      seal: store.seal,
      discardable: true,
      runLabel: (run) => runLabel(run),
      strings: { lang, allRuns: t("modal.runs.title"), sealedRun: t("modal.runs.rotated"), sealedUnavailableRun: t("modal.runs.locked"), noRuns: t("modal.runs.none") },
      onRestored: (run, restored) => {
        if (run !== undefined) void this.afterRestore(run, restored ?? []);
        this.emitChange();
      },
    };
  }

  /** Zurückbenennen fragt ohne die Einstellung je Datei; das ist lästig, aber kein Klartext-Weg, darum nur ein Hinweis. */
  private warnLinksOff(): void {
    if (!linksFollowMoves(this.app)) new Notice(t("modal.runs.linksOff"), 10000);
  }

  /** Die Läufe dieses Geräts: Zurückholen (mit Sicherungslauf davor), Verwerfen einzeln oder alle. */
  async runRestoreRun(): Promise<void> {
    this.warnLinksOff();
    openRunList(this.app, this.runListOptions());
    await Promise.resolve();
  }

  /** Dieselbe Liste im Reiter „Aktionen“. */
  mountRuns(parent: HTMLElement): RunListHandle {
    return mountRunList(this.app, parent, { ...this.runListOptions(), onRestoreStart: () => { this.warnLinksOff(); } });
  }

  /** Was ein Import braucht (`import-run.ts`). */
  importHost(): ImportHost {
    return { ...this.batchHost(), importPorts: obsidianImportPorts(this.app), imports: this.importMemory() };
  }

  /** Die gemerkten Importe stehen an den Profilen in den Plugin-Daten. */
  private importMemory(): ImportMemory {
    return {
      all: () => this.settings.importProfiles,
      store: async (name, imported) => {
        const profile = this.settings.importProfiles.find((p) => p.name === name);
        // Umbenannt oder gelöscht, während geschrieben wurde: sagen (`unremembered`), nicht still übergehen.
        if (profile === undefined) throw new Error("the import profile is gone");
        Object.assign(profile, withImported(profile, imported));
        const targets = profile.imported.map((e) => e.target).join("\n");
        const isKept = (stored: Record<string, unknown>): boolean => loadSettings(stored).importProfiles.some((p) => p.name === name && p.imported.map((e) => e.target).join("\n") === targets);
        // Das gewöhnliche Speichern danach wiederholt es und sagt es, wenn data.json nur kurz gesperrt war oder es dabei bleibt.
        await this.persistChecked(isKept).catch(async (e: unknown) => { await this.persistSettings(); throw e; });
      },
    };
  }

  /** Nach dem Zurückholen: Register, die vom Import angelegten leeren Ordner und, wenn Links nicht nachgezogen werden, ein Hinweis (nur bei zurückbenannten Notizen). */
  private async afterRestore(id: string, restored: readonly string[]): Promise<void> {
    await this.forgetRestoredImports(id, restored);
    try {
      const run = (await listRuns(this.app, { pluginId: this.plugin.manifest.id, seal: this.runStore().seal })).runs.find((r) => r.id === id);
      if (run === undefined) return;
      const protocol = run.manifest.meta?.import as ImportProtocol | undefined;
      await removeImportFolders(obsidianImportPorts(this.app), protocol?.folders ?? [], restored);
      if (!linksFollowMoves(this.app) && run.manifest.entries.some((e) => e.movedFrom !== undefined)) new Notice(t("modal.runs.linksOff.after"), 10000);
    } catch {
      new Notice(t("notice.failed"));
    }
  }

  /** Ein zurückgeholter Import darf wieder importiert werden. */
  private async forgetRestoredImports(run: string, restored: readonly string[]): Promise<void> {
    const ports = obsidianBatchPorts(this.app);
    try {
      await forgetRestored(this.importMemory(), (path) => Promise.resolve(ports.exists(path)), ports.files().map((f) => f.path), run, restored);
    } catch {
      new Notice(t("notice.failed"));
    }
  }

  /** Die Fenster und Meldungen des Imports; nur für Tests austauschbar. */
  importUi: ImportUi | null = null;

  /** Die Profile, die der Reiter „Aktionen“ anbietet; am Telefon keine. */
  importProfileNames(): string[] {
    return Platform.isDesktopApp ? this.settings.importProfiles.map((p) => p.name) : [];
  }

  private async pickProfile(): Promise<ImportProfile | null> {
    const profiles = this.settings.importProfiles;
    if (profiles.length === 0) { new Notice(t("import.noProfiles")); return null; }
    if (profiles.length === 1) return profiles[0] ?? null;
    return pickItem<ImportProfile>(this.app, { items: profiles, itemText: (p) => p.name, placeholder: t("import.pick") });
  }

  /** Import eines Profils; ohne Namen erst wählen. Er teilt die Sperre mit den Läufen über Ordner und Vault. */
  async runImport(name?: string): Promise<void> {
    if (!Platform.isDesktopApp) return;
    if (this.batchBusy) { new Notice(t("batch.busy")); return; }
    this.batchBusy = true;
    try {
      const profile = name === undefined ? await this.pickProfile() : (this.settings.importProfiles.find((p) => p.name === name) ?? null);
      if (profile === null) { if (name !== undefined) new Notice(t("import.unknownProfile")); return; }
      await runImportFlow(this.importHost(), profile, this.importUi ?? obsidianImportUi(this.app), () => { void this.runRestoreRun(); });
    } finally {
      this.batchBusy = false;
    }
  }

  /** Nach dem CLI-Aufruf: der Import wartet, die Prüfung öffnet der Nutzer. */
  private announceImport(name: string): void {
    actionNotice(t("import.waiting", name), [{ label: t("import.waiting.open"), run: () => { void this.runImport(name); } }]);
  }

  async runPseudonymizeSelection(): Promise<void> { await pseudonymizeSelection(this.noteHost()); }
  async runPseudonymizeNote(): Promise<void> { await pseudonymizeNote(this.noteHost()); }
  async runForget(): Promise<void> { const h = this.keyActionsHost(); if (h !== null) await runForget(h); }
  async runReplaceKey(): Promise<void> { const h = this.keyActionsHost(); if (h !== null) await runReplaceKey(h); }
  async runRemoveDevice(deviceId: string): Promise<void> { const h = this.keyActionsHost(); if (h !== null) await runRemoveDevice(h, deviceId); }
  async runSetUp(): Promise<void> { const h = this.setupHost(); if (h !== null) await runSetUp(h); }
  async runEnterCode(): Promise<void> { const h = this.setupHost(); if (h !== null) await runEnterCode(h); }
  async runShowCode(): Promise<void> { const h = this.setupHost(); if (h !== null) await runShowCode(h); }
}
