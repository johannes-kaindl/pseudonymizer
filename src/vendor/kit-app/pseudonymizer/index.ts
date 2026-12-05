// vendored from obsidian-kit@0.127.0, src/apps/pseudonymizer/index.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Pseudonymizer als App im Kit (Welle 42): ersetzt personenbezogene Daten durch stabile Platzhalter, hält die Zuordnung verschlüsselt in einer Gerätedatei je Gerät und setzt den Klartext beim Anzeigen und Kopieren
 *  wieder ein; Befehle, Ansicht, Einstellungs-Tab, Statusleiste, Obsidian-CLI und die Plugin-API v1 (Vertrag `pure/pseudonymizer-source`). Das Plugin trägt nur noch Manifest, `main.ts`
 *  (`extends Plugin`, ruft `mountPseudonymizer`), `styles.css` (Kopie von `PSEUDONYMIZER_CSS` aus `./css`, nicht aus diesem Index) und Doku; vendort wird `src/apps/pseudonymizer/` über `tools/kit-sync` nach
 *  `src/vendor/kit-app/pseudonymizer/`. Kein Export über das Haupt-Barrel.
 *
 *  Die Naht für Nachbar-Plugins, GUI-Smoke und Tests bleibt, wie sie am Plugin war: `plugin.api` (API v1), dazu `settings`, `device`, `memory`, `engine`, `tableStore`, `keys`, `reading`, `deviceId`, die Bedien-Methoden
 *  und `saveSettings`. Die Methoden liegen an der zurückgegebenen `PseudonymizerApp`; wer sie dort ersetzt (Test), ersetzt, was die App selbst ruft. */
import type { Plugin } from "obsidian";
import { initPluginLanguage } from "../../kit-obsidian/plugin-language";
import { PSEUDONYMIZER_STRINGS } from "./strings";
import { PseudonymizerApp } from "./obsidian/app";

export { PSEUDONYMIZER_STRINGS, PSEUDONYMIZER_STRINGS_EN, PSEUDONYMIZER_STRINGS_DE } from "./strings";
export { PseudonymizerApp } from "./obsidian/app";

/** Eigenschaften, die lesen und schreiben (Treiber und Tests setzen sie). */
const FIELDS = ["settings", "device", "api", "memory", "engine", "tableStore", "keys", "reading", "deviceId"] as const;
/** Methoden, an die App gebunden. */
const METHODS = [
  "state", "run", "onChange", "emitChange", "openView", "refreshTables", "saveSettings", "folderLocked", "devicesModel",
  "runPseudonymizeSelection", "runPseudonymizeNote", "runForget", "runReplaceKey", "runRemoveDevice", "runSetUp", "runEnterCode", "runShowCode",
] as const;

/** Was am Plugin-Objekt liegt (`deviceId` dazu, es ist privat an der App). */
export type PseudonymizerSeam = Pick<PseudonymizerApp, Exclude<(typeof FIELDS)[number], "deviceId"> | (typeof METHODS)[number]>;

function defineSeam(plugin: Plugin, app: PseudonymizerApp): void {
  const bag = app as unknown as Record<string, unknown>;
  const props: PropertyDescriptorMap = {};
  for (const name of FIELDS) props[name] = { get: () => bag[name], set: (v: unknown) => { bag[name] = v; }, configurable: true };
  for (const name of METHODS) props[name] = { value: (...a: unknown[]) => (bag[name] as (...x: unknown[]) => unknown).apply(app, a), configurable: true };
  Object.defineProperties(plugin, props);
}

/** Aufrufort: `onload`. Rückgabe ist die App (Zustand und Bedienung) für Verdrahtungstest und Tests. */
export async function mountPseudonymizer(plugin: Plugin): Promise<PseudonymizerApp> {
  // Die Sprache vor jedem sichtbaren Text: Obsidian liest Befehlsnamen nur beim Registrieren.
  initPluginLanguage({ strings: PSEUDONYMIZER_STRINGS });
  const app = new PseudonymizerApp(plugin);
  defineSeam(plugin, app);
  await app.load();
  return app;
}
