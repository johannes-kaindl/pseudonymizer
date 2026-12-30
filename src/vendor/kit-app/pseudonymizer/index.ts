// vendored from obsidian-kit@0.172.0, src/apps/pseudonymizer/index.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Pseudonymizer als App im Kit (Welle 42): ersetzt personenbezogene Daten durch stabile Platzhalter, hält die Zuordnung verschlüsselt in einer Gerätedatei je Gerät und setzt den Klartext beim Anzeigen und Kopieren
 *  wieder ein; Befehle, Ansicht, Einstellungs-Tab, Statusleiste, Obsidian-CLI und die Plugin-API v1 (Vertrag `pure/pseudonymizer-source`). Das Plugin trägt nur noch Manifest, `main.ts`
 *  (`extends Plugin`, ruft `mountPseudonymizer`), `styles.css` (Kopie von `PSEUDONYMIZER_CSS` aus `./css`, nicht aus diesem Index) und Doku; vendort wird `src/apps/pseudonymizer/` über `tools/kit-sync` nach
 *  `src/vendor/kit-app/pseudonymizer/`. Kein Export über das Haupt-Barrel.
 *
 *  Die Naht für Nachbar-Plugins, GUI-Smoke und Tests bleibt, wie sie am Plugin war: `plugin.api` (API v1), dazu `settings`, `device`, `memory`, `engine`, `tableStore`, `keys`, `reading`, `deviceId`, die Bedien-Methoden
 *  und `saveSettings`. Die Methoden liegen an der zurückgegebenen `PseudonymizerApp`; wer sie dort ersetzt (Test), ersetzt, was die App selbst ruft. */
import type { Plugin } from "obsidian";
import { exposeSeam } from "../../kit-obsidian/expose-seam";
import { initPluginLanguage } from "../../kit-obsidian/plugin-language";
import { PSEUDONYMIZER_STRINGS, START_OVER } from "./strings";
import { PseudonymizerApp } from "./obsidian/app";
import { watchExternalSettings } from "../../kit-obsidian/external-settings";
import { settingsFileTexts } from "../../kit-obsidian/settings-file-notices";
import { waitingPseudonymizer } from "../../kit/pseudonymizer-source";

export { PSEUDONYMIZER_STRINGS, PSEUDONYMIZER_STRINGS_EN, PSEUDONYMIZER_STRINGS_DE } from "./strings";
export { PseudonymizerApp } from "./obsidian/app";

/** Die Naht am Plugin-Objekt: Eigenschaften (Treiber und Tests setzen sie) … */
const FIELDS = ["settings", "device", "api", "memory", "engine", "tableStore", "keys", "reading", "deviceId"] as const;
/** … und Methoden; `exposeSeam` bindet sie an die App. */
const METHODS = [
  "state", "run", "onChange", "emitChange", "openView", "refreshTables", "saveSettings", "folderLocked", "devicesModel",
  "runPseudonymizeSelection", "runPseudonymizeNote", "runPseudonymizeFolder", "runPseudonymizeVault", "runReplaceIdsFolder", "runReplaceIdsVault", "runRestoreRun", "runForget", "runReplaceKey", "runRemoveDevice", "runSetUp", "runEnterCode", "runShowCode",
] as const;

/** Was am Plugin-Objekt liegt (`deviceId` dazu, es ist privat an der App). */
export type PseudonymizerSeam = Pick<PseudonymizerApp, Exclude<(typeof FIELDS)[number], "deviceId"> | (typeof METHODS)[number]>;

/** Aufrufort: `onload`. Rückgabe ist die App (Zustand und Bedienung) für Verdrahtungstest und Tests. */
export async function mountPseudonymizer(plugin: Plugin): Promise<PseudonymizerApp> {
  // Die Sprache vor jedem sichtbaren Text: Obsidian liest Befehlsnamen nur beim Registrieren.
  initPluginLanguage({ strings: PSEUDONYMIZER_STRINGS });
  const app = new PseudonymizerApp(plugin);
  exposeSeam(plugin, app, [...FIELDS, ...METHODS]);
  // Vor dem ersten loadData: Sync vom anderen Gerät neu einlesen (Kit `external-settings`).
  const external = watchExternalSettings(plugin, () => app.settings, (data) => app.reloadSettings(data), {
    startOver: START_OVER,
    waitingApi: waitingPseudonymizer(() => settingsFileTexts().waits(plugin.manifest.name)),
  });
  external.onUnload(() => { app.unload(); });
  await external.start(() => app.load());
  return app;
}
