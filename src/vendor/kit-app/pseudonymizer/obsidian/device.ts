// vendored from obsidian-kit@0.127.0, src/apps/pseudonymizer/obsidian/device.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { Platform } from "obsidian";
import type { App } from "obsidian";
import { DEVICE_KEY_PREFIX } from "../core/constants";
import { createDeviceStore, deviceFlag } from "../../../kit-obsidian/device-store";

export interface DeviceState {
  /** Klartext zeigen: je Gerät, nicht synchronisiert (Spec 8.6, Setzung 4). Ohne gespeicherten Wert an. */
  readonly showPlaintext: boolean;
  setShowPlaintext(on: boolean): void;
  /** Lesbarer Name für „Geräte und Schlüssel“; ohne gespeicherten Wert `Desktop-xxxx` oder `Mobile-xxxx`, danach stabil. */
  readonly deviceName: string;
  setDeviceName(name: string): void;
  /** Marke „Schlüssel ersetzen läuft“: die Kennung der alten Kette (hex), solange die Abschlussdatei liegt und der neue Schlüssel noch nicht abgelegt ist; sonst `null`. Nur die Heilung der eigenen Abschlussdatei liest sie. */
  readonly replacePending: string | null;
  setReplacePending(chainId: string | null): void;
}

type RandomFill = (array: Uint16Array) => Uint16Array;

/** Geräteeigene Werte: nur im lokalen Speicher von Obsidian, nie in `data.json` (sie wird mitsynchronisiert, Spec 8.2). Über den Kit-Baustein `createDeviceStore` (Welle 39):
 *  Schlüssel `pseudonymizer-<name>` wie bisher (Trenner `-`), ein Wurf des Speichers gilt als „nicht gespeichert“, die Vorgabe greift. Befunde bleiben im Speicher und gehen nie in `console`. */
export function createDeviceState(app: App, getRandomValues: RandomFill = (a) => crypto.getRandomValues(a)): DeviceState {
  const store = createDeviceStore(app, DEVICE_KEY_PREFIX.slice(0, -1), { separator: DEVICE_KEY_PREFIX.slice(-1) });
  const suffix = (): string => (getRandomValues(new Uint16Array(1))[0] ?? 0).toString(16).padStart(4, "0");
  // Als Text gespeichert (`deviceFlag`): Obsidian verwirft `false` beim Speichern (gemessen in filename-sanitizer, 1.15.1), „aus“ ginge verloren und der Vorgabewert „an“ käme zurück.
  const showPlaintext = store.value("show-plaintext", deviceFlag(true));
  const deviceName = store.value<string>("device-name", {
    fallback: () => `${Platform.isMobile ? "Mobile" : "Desktop"}-${suffix()}`,
    parse: (raw) => (typeof raw === "string" && raw.trim() !== "" ? raw : undefined),
    store: (name) => (name.trim() === "" ? null : name.trim()),
    persistFallback: true,
  });
  // Als Text gespeichert, nie als Boolean (siehe oben); `null` löscht.
  const replacePending = store.value<string | null>("replace-pending", {
    fallback: null,
    parse: (raw) => (typeof raw === "string" && raw !== "" ? raw : undefined),
  });
  return {
    get showPlaintext(): boolean { return showPlaintext.get(); },
    setShowPlaintext: (on) => { showPlaintext.set(on); },
    get deviceName(): string { return deviceName.get(); },
    setDeviceName: (name) => { deviceName.set(name); },
    get replacePending(): string | null { return replacePending.get(); },
    setReplacePending: (chainId) => { replacePending.set(chainId); },
  };
}
