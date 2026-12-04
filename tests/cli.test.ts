// Die Befehle am Obsidian-CLI, über das echte `onload` gegen den Kit-Mock (`runCli` steht für das CLI), mit echter Tabelle aus einer gesiegelten Gerätedatei. Alle Werte sind erfunden.
// Die Sentinel-Werte stehen in der Tabelle, in Notizen, im Gerätenamen und im Schlüsselbund; keine Antwort darf einen davon, einen Platzhalter, eine Kennung oder den Schlüssel tragen.
// Was nur das echte CLI zeigen kann, wird hier nicht behauptet.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("obsidian", async () => {
  const mock = await import("./vendor/kit/obsidian-mock");
  const fm = await import("../src/vendor/kit/frontmatter");
  // Der Mock kennt `parseYaml` nicht; für flache Eigenschaften liest der Kit-Leser dasselbe wie Obsidian. `komplex` steht für eine Eigenschaft, die Obsidian anders liest als der Kit-Leser.
  return { ...mock, parseYaml: (yaml: string) => (yaml.includes("komplex:") ? {} : fm.parseFrontmatter(`---\n${yaml}\n---\n`).data) };
});

import { Plugin, TFile, makeFakeApp, runCli } from "./vendor/kit/obsidian-mock";
import PseudonymizerPlugin from "../src/main";
import { pseudonymizerCliActions, type CliHost } from "../src/obsidian/cli";
import { registerCliActions } from "../src/vendor/kit-obsidian/cli-actions";
import { validateCliEnvelope, validateCliStatus } from "../src/vendor/kit/cli-contract";
import { findPlaceholders } from "../src/vendor/kit/placeholder";
import { encodeRecoveryCode } from "../src/vendor/kit/recovery-code";
import { tableSetException } from "../src/vendor/kit/placeholder-table";
import { FakeFs } from "./helpers/fake-fs";
import { CHAIN, ID_A, contentAt, hex, personTable, seedFile } from "./helpers/store-fixtures";
import { must, withValue } from "./helpers/table-fixtures";

const NAME = "Erika Sentinelwert";
const MAIL = "sentinel@example.org";
const KEPT = "Sentinelausnahme";
const DEVICE = "Sentinel-Rechner";
const NEW_MAIL = "neu.sentinel@example.org";

const NOTES: Record<string, string> = {
  "proof/known.md": `Notiz an ${NAME}, erreichbar unter ${MAIL}.\n`,
  "proof/open.md": `Neu hier: ${NEW_MAIL}, bekannt ist ${MAIL}.\n`,
  "proof/plain.md": "Nichts Besonderes.\n",
  "proof/holder.md": `Schon ersetzt: Person_${ID_A} war da.\n`,
  "proof/mail.md": `---\nmail_id: "<a@example.org>"\n---\nHallo ${NAME}\n`,
  "proof/empty.md": "\n",
  "proof/nested.md": `---\nkomplex: ${NAME}\n---\nNichts Besonderes.\n`,
  "proof/data.json": "{}",
  "twin/a/Twin.md": "a",
  "twin/b/Twin.md": "b",
};

const table = () => {
  const t = withValue(personTable(ID_A, NAME), ID_A, "mail", MAIL);
  return must(tableSetException(t, KEPT, true));
};

type Envelope = Record<string, unknown> & { data: Record<string, unknown>; error: { code: string; message: string } };

interface Rig {
  plugin: PseudonymizerPlugin;
  /** Alles, was ein Aufruf verändern könnte. */
  snapshot(): string;
  /** Ruft einen Befehl, prüft die Antwort auf Verbotenes und liefert sie. */
  text(command: string, params?: Record<string, string>): Promise<string>;
  json(command: string, params?: Record<string, string>): Promise<Envelope>;
}

const flush = async (): Promise<void> => { for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 0)); };

async function rig(mode: "ready" | "locked" | "not-set-up" = "ready", before: (p: PseudonymizerPlugin) => void = () => undefined): Promise<Rig> {
  const fs = new FakeFs("_pseudonymizer");
  const secrets = new Map<string, string>();
  const forbidden = [NAME, "Sentinelwert", MAIL, NEW_MAIL, KEPT, DEVICE, ID_A, hex(CHAIN.key)];
  if (mode !== "not-set-up") await seedFile(fs, { deviceId: "dev-seed", stand: 0, table: table(), name: DEVICE });
  if (mode === "ready") {
    const code = encodeRecoveryCode(await contentAt(CHAIN, 0));
    if (!code.ok) throw new Error("fixture");
    secrets.set("pseudonymizer-key", code.code);
    forbidden.push(code.code);
  }
  const notes = new Map(Object.entries(NOTES));
  const files = new Map([...notes.keys()].map((p) => [p, new TFile(p)]));
  const store = new Map<string, unknown>([["pseudonymizer-device-name", DEVICE]]);
  const app = makeFakeApp();
  let noteWrites = 0;
  Object.assign(app, {
    loadLocalStorage: (k: string) => store.get(k) ?? null,
    saveLocalStorage: (k: string, v: unknown) => { store.set(k, v); },
    secretStorage: { getSecret: (id: string) => secrets.get(id) ?? "", setSecret: (id: string, v: string) => { secrets.set(id, v); } },
  });
  Object.assign(app.workspace, { onLayoutReady: (cb: () => void) => { cb(); }, iterateAllLeaves: () => undefined, containerEl: { ownerDocument: { body: { querySelectorAll: () => [] } } } });
  app.workspace.getLeavesOfType = () => [];
  Object.assign(app.vault, { configDir: ".obsidian", adapter: fs.adapter, on: () => ({}), offref: () => undefined });
  app.vault.getAbstractFileByPath.mockImplementation((p: string) => files.get(p) ?? null);
  app.vault.getFiles = () => [...files.values()];
  app.vault.read = (f: TFile) => Promise.resolve(notes.get(f.path) ?? "");
  app.vault.process = () => { noteWrites++; return Promise.resolve(""); };
  app.vault.modify = () => { noteWrites++; return Promise.resolve(); };
  app.metadataCache.getFirstLinkpathDest.mockImplementation((name: string) => [...files.values()].find((f) => f.basename === name) ?? null);

  const Ctor = PseudonymizerPlugin as unknown as new (app: unknown, manifest: unknown) => PseudonymizerPlugin;
  const plugin = new Ctor(app, { id: "pseudonymizer", name: "Pseudonymizer", version: "9.9.9" });
  (plugin as unknown as { registerEditorExtension(e: unknown): void }).registerEditorExtension = () => undefined;
  before(plugin);
  await plugin.onload();
  await flush();

  const check = (answer: string): string => {
    for (const secret of forbidden) expect(answer.toLowerCase()).not.toContain(secret.toLowerCase());
    expect(findPlaceholders(answer)).toEqual([]);
    return answer;
  };
  const text = async (command: string, params: Record<string, string> = {}): Promise<string> => check(await runCli(plugin, command, params));
  return {
    plugin, text,
    snapshot: () => JSON.stringify([[...notes], noteWrites, fs.log, [...fs.files].map(([p, f]) => [p, hex(f.bytes)]), [...secrets], [...store]]),
    json: async (command, params = {}) => {
      const env = JSON.parse(await text(command, { ...params, format: "json" })) as Envelope;
      expect(validateCliEnvelope(env)).toEqual([]);
      return env;
    },
  };
}

const breakReading = (r: Rig): void => {
  (r.plugin as unknown as { app: { vault: { read: () => Promise<string> } } }).app.vault.read = () => Promise.reject(new Error(`broken at ${NAME} ${MAIL}`));
};

beforeEach(() => {
  vi.stubGlobal("window", { setInterval: () => 1, clearInterval: () => undefined, setTimeout });
});

const COMMANDS = ["pseudonymizer:status", "pseudonymizer:contains-placeholder", "pseudonymizer:pseudonymize-note"];

describe("registration", () => {
  it("describes its actions without a defect", () => {
    const host: CliHost = { notes: { ports: () => { throw new Error("unused"); }, parseYaml: () => ({}) }, tableState: () => "ready", containsPlaceholder: () => false, plan: () => ({ error: "locked", message: "" }) };
    const Bare = Plugin as unknown as new (app: unknown, manifest: unknown) => never;
    const registered = registerCliActions(new Bare(makeFakeApp(), { id: "pseudonymizer", name: "Pseudonymizer", version: "1.0.0" }), pseudonymizerCliActions(host), { state: () => ({}) });
    expect(registered.defects).toEqual([]);
    expect(registered.commands).toEqual(COMMANDS);
  });
  it("is wired in onload, and takes no text on the command line", async () => {
    const r = await rig();
    const handlers = (r.plugin as unknown as { cliHandlers: Record<string, { flags: Record<string, unknown> | null }> }).cliHandlers;
    expect(Object.keys(handlers)).toEqual(COMMANDS);
    expect(Object.values(handlers).flatMap((h) => Object.keys(h.flags ?? {})).filter((f) => !["path", "file", "dry-run", "format"].includes(f))).toEqual([]);
  });
  it("loads all the same on an app without the CLI API", async () => {
    const r = await rig("ready", (p) => { (p as unknown as { registerCliHandler: unknown }).registerCliHandler = undefined; });
    expect(r.plugin.api.status().state).toBe("ready");
    expect(Object.keys((r.plugin as unknown as { cliHandlers: object }).cliHandlers)).toEqual([]);
  });
});

describe("pseudonymizer:status", () => {
  it("shows state, switches, settings and counts, and writes nothing", async () => {
    const r = await rig();
    const before = r.snapshot();
    const env = await r.json("pseudonymizer:status");
    expect(validateCliStatus(env as never)).toEqual([]);
    expect(env.data.state).toMatchObject({ table_state: "ready", lock_reason: "none", show_plaintext: true, table_folder: "_pseudonymizer", copy_mode: "placeholder", rule_patterns: true, key_stand: 0, saved_code: "none", entries: 1, device_file_problems: 0 });
    await r.text("pseudonymizer:status");
    expect(r.snapshot()).toBe(before);
  });
  it("names the reason while locked, without counts of the table", async () => {
    const r = await rig("locked");
    const state = (await r.json("pseudonymizer:status")).data.state as Record<string, unknown>;
    expect(state).toMatchObject({ table_state: "locked", lock_reason: "no-key", device_files: 1, device_files_read: 0 });
    for (const key of ["entries", "key_stand", "saved_code"]) expect(state).not.toHaveProperty(key);
  });
  it("works before the table is set up", async () => {
    const r = await rig("not-set-up");
    expect((await r.json("pseudonymizer:status")).data.state).toMatchObject({ table_state: "not-set-up", device_files: 0 });
  });
});

describe("pseudonymizer:contains-placeholder", () => {
  it("answers yes or no for a note, in every table state, without showing the placeholder", async () => {
    for (const mode of ["ready", "locked", "not-set-up"] as const) {
      const r = await rig(mode);
      const before = r.snapshot();
      const yes = await r.json("pseudonymizer:contains-placeholder", { path: "proof/holder.md" });
      expect(yes).toMatchObject({ ok: true, effect: "none", data: { note: "proof/holder.md", contains_placeholder: true } });
      const no = await r.json("pseudonymizer:contains-placeholder", { file: "plain" });
      expect(no.data).toEqual({ note: "proof/plain.md", contains_placeholder: false });
      expect(await r.text("pseudonymizer:contains-placeholder", { path: "proof/known.md" })).toContain("contains no placeholder");
      expect(r.snapshot()).toBe(before);
    }
  });
  it("refuses text, a missing target, a wrong target and unknown parameters", async () => {
    const r = await rig();
    for (const params of [{ text: NAME }, { path: "proof/plain.md", text: NAME }, { path: "proof/plain.md", vault: "x" }, {}, { path: "proof/data.json" }] as Record<string, string>[]) {
      expect((await r.json("pseudonymizer:contains-placeholder", params)).error.code).toBe("usage");
    }
    expect((await r.json("pseudonymizer:contains-placeholder", { path: "proof/missing.md" })).error.code).toBe("not-found");
  });
  it("lets nothing of a thrown message out", async () => {
    const r = await rig();
    breakReading(r);
    expect((await r.json("pseudonymizer:contains-placeholder", { path: "proof/plain.md" })).error.code).toBe("failed");
  });
});

describe("pseudonymizer:pseudonymize-note (preview only)", () => {
  it("a dry run counts known places and open values and writes nothing", async () => {
    const r = await rig();
    const before = r.snapshot();
    const env = await r.json("pseudonymizer:pseudonymize-note", { path: "proof/open.md", "dry-run": "true" });
    expect(env).toMatchObject({ ok: true, dry_run: true, planned: { effect: "changed", paths: ["proof/open.md"] }, data: { note: "proof/open.md", known_places: 1, open_values: 1, open_by_kind: { mail: 1 }, skipped_properties: 0 } });
    expect(await r.text("pseudonymizer:pseudonymize-note", { path: "proof/open.md", "dry-run": "true" })).toContain("would need a decision");
    expect(r.snapshot()).toBe(before);
  });
  it("a real run is needs-review with open values and also with only decided ones: nothing is written", async () => {
    const r = await rig();
    const before = r.snapshot();
    for (const [path, known, open] of [["proof/open.md", 1, 1], ["proof/known.md", 2, 0]] as const) {
      const env = await r.json("pseudonymizer:pseudonymize-note", { path });
      expect(env).toMatchObject({ ok: false, error: { code: "needs-review" }, needs_review: [path], data: { known_places: known, open_values: open, planned: { effect: "changed", paths: [path] } } });
      expect(env).not.toHaveProperty("effect");
      await r.text("pseudonymizer:pseudonymize-note", { path });
    }
    expect(r.snapshot()).toBe(before);
  });
  it("a note with nothing to replace is unchanged, in a dry run and in a real run", async () => {
    const r = await rig();
    const before = r.snapshot();
    expect(await r.json("pseudonymizer:pseudonymize-note", { path: "proof/plain.md" })).toMatchObject({ ok: true, effect: "unchanged", paths: [] });
    expect(await r.json("pseudonymizer:pseudonymize-note", { path: "proof/plain.md", "dry-run": "true" })).toMatchObject({ ok: true, planned: { effect: "unchanged" } });
    expect(r.snapshot()).toBe(before);
  });
  it("counts properties it cannot read as a whole and never names their value", async () => {
    const r = await rig();
    expect((await r.json("pseudonymizer:pseudonymize-note", { path: "proof/nested.md", "dry-run": "true" })).data).toMatchObject({ skipped_properties: 1 });
  });
  it("refuses a mailstone note and an empty note", async () => {
    const r = await rig();
    const before = r.snapshot();
    for (const path of ["proof/mail.md", "proof/empty.md"]) {
      expect((await r.json("pseudonymizer:pseudonymize-note", { path })).error.code).toBe("refused");
      expect((await r.json("pseudonymizer:pseudonymize-note", { path, "dry-run": "true" })).error.code).toBe("refused");
    }
    expect(r.snapshot()).toBe(before);
  });
  it("refuses while locked or not set up", async () => {
    for (const [mode, word] of [["locked", "locked"], ["not-set-up", "not set up"]] as const) {
      const r = await rig(mode);
      const before = r.snapshot();
      for (const dry of [{}, { "dry-run": "true" }] as Record<string, string>[]) {
        const env = await r.json("pseudonymizer:pseudonymize-note", { path: "proof/known.md", ...dry });
        expect(env.error.code).toBe("refused");
        expect(env.error.message).toContain(word);
      }
      expect(r.snapshot()).toBe(before);
    }
  });
  it("needs one note: no scope, folder, all, text, a non-note and an ambiguous name are usage", async () => {
    const r = await rig();
    for (const params of [{}, { folder: "proof" }, { all: "true" }, { path: "proof/known.md", text: NAME }, { path: "proof/data.json" }, { file: "Twin" }] as Record<string, string>[]) {
      expect((await r.json("pseudonymizer:pseudonymize-note", params)).error.code).toBe("usage");
    }
    expect((await r.json("pseudonymizer:pseudonymize-note", { path: "proof/missing.md" })).error.code).toBe("not-found");
  });
  it("lets nothing of a thrown message out, and claims no effect", async () => {
    const r = await rig();
    breakReading(r);
    for (const dry of [{}, { "dry-run": "true" }] as Record<string, string>[]) {
      const env = await r.json("pseudonymizer:pseudonymize-note", { path: "proof/known.md", ...dry });
      expect(env.error.code).toBe("failed");
      expect(env).not.toHaveProperty("effect");
    }
  });
});
