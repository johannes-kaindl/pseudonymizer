// vendored from obsidian-kit@0.178.0, src/apps/pseudonymizer/obsidian/device.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { App } from "obsidian";
import { DEVICE_KEY_PREFIX } from "../core/constants";
import { visibleVaultPath } from "../../../kit/visible-path";
import { createDeviceStore, deviceFlag, deviceName } from "../../../kit-obsidian/device-store";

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
  /** Der Tabellen-Ordner, mit dem dieses Gerät zuletzt gearbeitet hat: data.json wird mitsynchronisiert und kann nach einem Neustart schon den neuen Ort nennen, während die Dateien noch im alten liegen. */
  readonly tablesFolder: string | null;
  setTablesFolder(folder: string): void;
  /** Schlüsselbund-Kennungen, unter denen dieses Gerät den Schlüssel abgelegt hat, die jüngste zuerst. */
  readonly keyIds: string[];
  setKeyIds(ids: string[]): void;
  /** Das Vault-Salz zur jüngsten Kennung (kein Geheimnis), `""` ohne: eine ältere Fassung auf einem anderen Gerät speichert data.json ohne das Feld. */
  readonly keySalt: string;
  setKeySalt(salt: string): void;
  /** Kette (hex) des zuletzt abgelegten Schlüssels. */
  readonly ownChain: string | null;
  setOwnChain(chainId: string): void;
}

type RandomFill = (array: Uint16Array) => Uint16Array;

/** Geräteeigene Werte: nur im lokalen Speicher von Obsidian, nie in `data.json` (sie wird mitsynchronisiert, Spec 8.2). Über den Kit-Baustein `createDeviceStore` (Welle 39):
 *  Schlüssel `pseudonymizer-<name>` wie bisher (Trenner `-`), ein Wurf des Speichers gilt als „nicht gespeichert“, die Vorgabe greift. Befunde bleiben im Speicher und gehen nie in `console`. */
export function createDeviceState(app: App, getRandomValues: RandomFill = (a) => crypto.getRandomValues(a)): DeviceState {
  const store = createDeviceStore(app, DEVICE_KEY_PREFIX.slice(0, -1), { separator: DEVICE_KEY_PREFIX.slice(-1) });
  // Als Text gespeichert (`deviceFlag`): Obsidian verwirft `false` beim Speichern (gemessen in filename-sanitizer, 1.15.1), „aus“ ginge verloren und der Vorgabewert „an“ käme zurück.
  const showPlaintext = store.value("show-plaintext", deviceFlag(true));
  const name = store.value("device-name", deviceName({ random: () => getRandomValues(new Uint16Array(1))[0] ?? 0 }));
  // Als Text gespeichert, nie als Boolean (siehe oben); `null` löscht.
  const replacePending = store.value<string | null>("replace-pending", {
    fallback: null,
    parse: (raw) => (typeof raw === "string" && raw !== "" ? raw : undefined),
  });
  const tablesFolder = store.value<string | null>("tables-folder", {
    fallback: null,
    parse: (raw) => (typeof raw === "string" && visibleVaultPath(raw) === raw ? raw : undefined),
  });
  const keyIds = store.value<string[]>("key-ids", {
    fallback: [],
    parse: (raw) => (Array.isArray(raw) && raw.every((id) => typeof id === "string" && id !== "") ? (raw as string[]) : undefined),
  });
  const keySalt = store.value<string>("key-salt", {
    fallback: "",
    parse: (raw) => (typeof raw === "string" && /^[0-9a-f]{32}$/.test(raw) ? raw : undefined),
  });
  const ownChain = store.value<string | null>("own-chain", {
    fallback: null,
    parse: (raw) => (typeof raw === "string" && raw !== "" ? raw : undefined),
  });
  return {
    get keyIds(): string[] { return keyIds.get(); },
    setKeyIds: (ids) => { keyIds.set(ids); },
    get keySalt(): string { return keySalt.get(); },
    setKeySalt: (salt) => { keySalt.set(salt); },
    get ownChain(): string | null { return ownChain.get(); },
    setOwnChain: (chainId) => { ownChain.set(chainId); },
    get tablesFolder(): string | null { return tablesFolder.get(); },
    setTablesFolder: (folder) => { tablesFolder.set(folder); },
    get showPlaintext(): boolean { return showPlaintext.get(); },
    setShowPlaintext: (on) => { showPlaintext.set(on); },
    get deviceName(): string { return name.get(); },
    setDeviceName: (value) => { name.set(value); },
    get replacePending(): string | null { return replacePending.get(); },
    setReplacePending: (chainId) => { replacePending.set(chainId); },
  };
}
