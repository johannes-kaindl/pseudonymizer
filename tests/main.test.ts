// Verdrahtung: `main.ts` montiert die vendorte App, und `styles.css` ist die Kopie der App-Konstante. Die Fachtests liegen im obsidian-kit (`tests/apps/pseudonymizer`).
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { makeFakeApp } from "./vendor/kit/obsidian-mock";
import PseudonymizerPlugin from "../src/main";
import { PSEUDONYMIZER_CSS } from "../src/vendor/kit-app/pseudonymizer/css";
import type { PseudonymizerSeam } from "../src/vendor/kit-app/pseudonymizer";
import { isPseudonymizerApi } from "../src/vendor/kit/pseudonymizer-source";
import { findVendoredCss, missingKitCss } from "./vendor/kit/kit-css";

const MANIFEST = { id: "pseudonymizer", name: "Pseudonymizer", version: "0.0.0" };
const COMMANDS = ["toggle-plaintext", "pseudonymize-selection", "pseudonymize-note", "search-plaintext", "lookup-placeholder", "copy-plaintext", "copy-placeholders", "forget-person", "show-recovery-code", "enter-recovery-code", "replace-key", "open-view", "set-up", "pseudonymize-folder", "pseudonymize-vault", "restore-run", "import-files", "replace-ids-folder", "replace-ids-vault"];

beforeEach(() => {
  vi.stubGlobal("window", { setInterval: () => 1, clearInterval: () => undefined });
  vi.stubGlobal("activeDocument", { body: { querySelectorAll: () => [] } });
});

function fakeApp(): unknown {
  const app = makeFakeApp();
  const store = new Map<string, unknown>();
  Object.assign(app, {
    loadLocalStorage: (k: string) => store.get(k) ?? null,
    saveLocalStorage: (k: string, v: unknown) => { store.set(k, v); },
    secretStorage: { getSecret: () => "", setSecret: () => undefined },
  });
  Object.assign(app.workspace, { onLayoutReady: () => undefined, iterateAllLeaves: () => undefined, containerEl: { ownerDocument: { body: { querySelectorAll: () => [] } } } });
  Object.assign(app.vault, { configDir: ".obsidian", on: () => ({}), offref: () => undefined });
  return app;
}

describe("Verdrahtung", () => {
  it("montiert die Kit-App beim Laden: neunzehn Befehle, Ansicht, CLI, Einstellungs-Tab und Plugin-API v1 am Plugin-Objekt", async () => {
    const plugin = new PseudonymizerPlugin(fakeApp() as never, MANIFEST as never);
    const mock = plugin as unknown as { commands: { id: string }[]; views: Record<string, unknown>; cliHandlers: Record<string, unknown>; settingTabs: unknown[] };
    await plugin.onload();
    expect(mock.commands.map((c) => c.id).sort()).toEqual([...COMMANDS].sort());
    expect(Object.keys(mock.views)).toEqual(["pseudonymizer-view"]);
    expect(Object.keys(mock.cliHandlers).sort()).toEqual(["check-ids", "contains-placeholder", "import", "status"].map((n) => `${MANIFEST.id}:${n}`));
    expect(mock.settingTabs).toHaveLength(1);
    const seam = plugin as unknown as PseudonymizerSeam;
    expect(isPseudonymizerApi(seam.api)).toBe(true);
    expect(seam.api.status()).toEqual({ state: "not-set-up", showPlaintext: true });
    expect(seam.settings.folder).toBe("_pseudonymizer");
  });

  it("styles.css ist die Kopie der App-Konstante", () => {
    const css = readFileSync("styles.css", "utf8");
    expect(css.slice(css.indexOf("\n") + 1)).toBe(PSEUDONYMIZER_CSS);
  });

  // Kit-Vertrag: die `*_CSS`-Konstanten gevendorter Bausteine stehen wortgleich in der styles.css.
  it("die gevendorten Bausteine tragen CSS-Konstanten, und styles.css führt sie wortgleich", () => {
    expect(findVendoredCss("src/vendor/kit-obsidian").length).toBeGreaterThan(0);
    expect(missingKitCss("src/vendor/kit-obsidian", readFileSync("styles.css", "utf8"))).toEqual([]);
  });
});
