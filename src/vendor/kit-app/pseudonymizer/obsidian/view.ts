// vendored from obsidian-kit@0.159.6, src/apps/pseudonymizer/obsidian/view.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { ItemView } from "obsidian";
import type { WorkspaceLeaf } from "obsidian";
import { VIEW_TABS, VIEW_TYPE_PSEUDONYMIZER, stateIndicator, type CommandId, type ViewTab } from "../core/commands";
import type { DevicesModel } from "../core/devices-view";
import type { LockReason, PluginState } from "../core/status";
import { t } from "../../../kit/i18n";
import { buildHubInto, type HubController, type HubPanel } from "../../../kit-obsidian/hub";
import { buildStatus, paintStatus } from "../../../kit-obsidian/status-indicator";
import type { RunListHandle } from "../../../kit-obsidian/snapshot-browser";
import { renderDeviceFiles, renderDevices } from "./devices-panel";
import { renderExceptions } from "./exceptions-panel";
import type { PersonsApi } from "./persons-actions";
import { renderPersons, type PersonsPanelState } from "./persons-panel";

/** Was die Ansicht vom Plugin braucht (`PseudonymizerApp` erfüllt es über Adapter in `app.ts`). */
export interface ViewHost {
  state(): PluginState;
  run(id: CommandId): void;
  onChange(cb: () => void): () => void;
  /** Warum das Plugin gesperrt ist (`null`, wenn nicht gesperrt). */
  lockReason(): LockReason | null;
  /** Der Ordner der Tabelle aus den Einstellungen. */
  folder(): string;
  /** Das Modell für „Geräte und Schlüssel“. */
  devices(): DevicesModel;
  deviceName(): string;
  setDeviceName(name: string): void;
  /** Entfernt ein fremdes Gerät (Dialog, Übernehmen, Löschen). */
  removeDevice(deviceId: string): void;
  /** Die Handlungen und der Stand der Reiter Personen und Ausnahmen (Aufgabe 18). */
  persons: PersonsApi;
  /** Die Liste der Läufe (Zurückholen, Verwerfen) für den Reiter „Aktionen“. */
  mountRuns(parent: HTMLElement): RunListHandle;
  /** Die Namen der Import-Profile; am Telefon leer. */
  importProfiles(): readonly string[];
  /** Startet den Import eines Profils. */
  runImport(profile: string): void;
}

const LOCK_REASONS: readonly LockReason[] = ["no-key", "table-missing", "foreign-chain", "key-opens-nothing", "unreadable", "key-corrupt", "storage-failed", "key-replaced"];

/** Ein Reiter: Zustand oben als Status-Indikator, darunter der Inhalt (nur im Zustand `ready`; sonst der Zustand mit seinem Ausweg und keine Handlung). */
class TabPanel implements HubPanel<ViewTab> {
  private container: HTMLElement | null = null;
  private unsubscribe: (() => void) | null = null;
  /** Solange das Namensfeld den Fokus hat, malt eine Änderung die Seite nicht neu (sonst ginge die Eingabe verloren). */
  private editing = false;
  /** Ein Neuzeichnen nach dem Verlassen des Namensfelds wartet, solange die Maus im Reiter gedrückt ist: `blur` kommt beim `mousedown` auf einen Knopf, und ein Neuzeichnen
   *  tauschte den Knopf vor seinem `click` aus (der erste Klick ginge verloren). Nachgeholt wird es beim `click` am Reiter, also nach dem Klick-Handler des Knopfs. */
  private pressed = false;
  private pending = false;
  /** Suche und aufgeklappter Eintrag des Reiters Personen überleben das Neuzeichnen. */
  private readonly personsState: PersonsPanelState = { query: "", selected: null };
  /** Die Liste der Läufe wird einmal gebaut und beim Neuzeichnen wieder eingehängt. */
  private runs: RunListHandle | null = null;
  constructor(private readonly tab: (typeof VIEW_TABS)[number], private readonly host: ViewHost) {}

  get id(): ViewTab { return this.tab.id; }
  get icon(): string { return this.tab.icon; }
  get label(): string { return t(this.tab.labelKey); }

  mount(container: HTMLElement): void {
    this.container = container;
    container.addEventListener("pointerdown", () => { this.pressed = true; });
    container.addEventListener("pointerup", () => { this.pressed = false; });
    container.addEventListener("click", () => { if (this.pending) this.render(); });
    this.unsubscribe = this.host.onChange(() => { this.render(); });
    this.render();
  }

  onShow(): void { this.render(); }

  destroy(): void { this.unsubscribe?.(); this.unsubscribe = null; this.runs?.destroy(); this.runs = null; }

  private render(): void {
    const c = this.container;
    if (!c || this.editing) return;
    // Auch eine Änderung des Hosts (etwa das Speichern des Namens, das nach dem `blur` fertig wird) tauscht den Knopf nicht vor seinem `click` aus.
    if (this.pressed) { this.pending = true; return; }
    this.pending = false;
    c.empty();
    c.addClass("pseu-panel");
    const state = this.host.state();

    const ind = stateIndicator(state);
    paintStatus(buildStatus(c), ind.phase, t(ind.textKey));

    if (state === "ready") {
      const editing = (on: boolean): void => {
        this.editing = on;
        if (on) this.pressed = false;
        else if (this.pressed) this.pending = true;
        else this.render();
      };
      if (this.tab.id === "actions") this.renderActions(c);
      else if (this.tab.id === "devices") renderDevices(c, this.host, editing);
      else if (this.tab.id === "persons") renderPersons(c, this.host.persons, this.personsState);
      else renderExceptions(c, this.host.persons);
      return;
    }
    const empty = c.createDiv({ cls: "pseu-empty" });
    const actions = (): HTMLElement => empty.createDiv({ cls: "pseu-empty-actions" });
    if (state === "locked") {
      // Der Ausweg aus `locked`: Hinweis auf die Ordner-Einstellung und „Code eingeben“; nie „neu einrichten“ als Vorgabe (Plan Aufgabe 12).
      const reason = this.host.lockReason();
      const key = reason !== null && LOCK_REASONS.includes(reason) ? `view.locked.${reason}` : "view.empty.locked";
      empty.createDiv({ text: t(key, this.host.folder()) });
      this.button(actions(), t("view.action.enterCode"), "enter-recovery-code");
      if (this.tab.id === "devices") renderDeviceFiles(c, this.host.devices());
      return;
    }
    empty.createDiv({ text: t("view.empty.notSetUp") });
    const box = actions();
    // „Einrichten“ und „Code eingeben“ sind gleichwertig (Spec 9): kein `mod-cta`, beide gleich gewichtet.
    this.button(box, t("view.action.setUp"), "set-up");
    this.button(box, t("view.action.enterCode"), "enter-recovery-code");
  }

  /** Nur Zugänge: die Knöpfe rufen dieselben Befehle wie Palette und Datei-Menü, die Liste ist die von „Lauf zurückholen“. */
  private renderActions(c: HTMLElement): void {
    const root = c.createDiv({ cls: "pseu-actions" });
    const bar = root.createDiv({ cls: "pseu-actions-buttons" });
    this.button(bar, t("view.actions.folder"), "pseudonymize-folder");
    this.button(bar, t("view.actions.vault"), "pseudonymize-vault");
    for (const name of this.host.importProfiles()) {
      const b = bar.createEl("button", { text: t("view.actions.import", name), attr: { type: "button" } });
      b.addEventListener("click", () => { this.host.runImport(name); });
    }
    root.createEl("h4", { text: t("view.actions.runs") });
    if (this.runs === null) {
      this.runs = this.host.mountRuns(root);
    } else {
      root.appendChild(this.runs.el);
      void this.runs.refresh();
    }
  }

  private button(parent: HTMLElement, text: string, id: CommandId): void {
    const b = parent.createEl("button", { text, attr: { type: "button" } });
    b.addEventListener("click", () => { this.host.run(id); });
  }
}

/** Genau eine Ansicht mit vier Reitern über die Hub-Tab-Leiste des Kits (Spec 8.9). */
export class PseudonymizerView extends ItemView {
  private hub: HubController<ViewTab> | null = null;

  constructor(leaf: WorkspaceLeaf, private readonly host: ViewHost) { super(leaf); }

  getViewType(): string { return VIEW_TYPE_PSEUDONYMIZER; }
  getDisplayText(): string { return t("view.title"); }
  getIcon(): string { return "users"; }

  onOpen(): Promise<void> {
    this.contentEl.addClass("pseu-root");
    this.hub = buildHubInto<ViewTab>(this.contentEl, VIEW_TABS.map((tab) => new TabPanel(tab, this.host)), "persons");
    return Promise.resolve();
  }

  onClose(): Promise<void> {
    this.hub?.destroy();
    this.hub = null;
    return Promise.resolve();
  }

  showTab(tab: ViewTab): void { this.hub?.setTab(tab); }
}
