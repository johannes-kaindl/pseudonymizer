// vendored from obsidian-kit@0.161.6, src/apps/pseudonymizer/obsidian/batch-undo.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Versiegeln, Listen, Zurückholen und Verwerfen der Läufe (Spec pseudonymisierung-im-stapel §5). Versiegelt wird mit dem Umschlag aus code-kit unter dem Schlüssel des AKTUELLEN Stands:
// nach „Person vergessen“ oder „Schlüssel ersetzen“ ist ein älterer Lauf nicht mehr zu öffnen (gewollt). Keine Meldung trägt Pfad oder Inhalt.
import type { App } from "obsidian";
import { discardRun, listRuns, restoreRun, RunLockedError, RunUnavailableError, type RunSeal } from "../../../kit-obsidian/run-snapshot";
import { openEnvelope, readEnvelopeHeader, sealEnvelope } from "../../../kit/key-envelope";
import { advanceTo, encryptionKey, wipe, type ChainState } from "../../../kit/key-ratchet";
import { bytesToHex } from "../../../kit/bytes-hex";
import type { MemoryTable } from "../core/memory-table";
import type { KeyStore } from "../../../kit/key-store";

export interface RunSealHost {
  memory: MemoryTable;
  keys: Pick<KeyStore, "read">;
  deviceId(): string;
}

const unavailable = (): Error => new Error("locked or not ready");

/** Der Schlüssel des Stands der offenen Tabelle. Wirft, solange gesperrt oder vorübergehend nicht möglich (Vertrag von `RunSeal.open`). */
async function currentKey(h: RunSealHost): Promise<{ key: CryptoKey; chainId: Uint8Array; stand: number }> {
  const stand = h.memory.stand();
  if (h.memory.state() !== "ready" || stand === null) throw unavailable();
  const content = h.keys.read();
  if (content === null || "error" in content) throw unavailable();
  let state: ChainState = { chainId: Uint8Array.from(content.chainId), stand: content.stand, chainKey: content.key };
  try {
    // Der Schlüsselbund darf der Datei nachhängen (Schreiben gescheitert), nie voraus sein.
    const ahead = await advanceTo(state, stand);
    if (!ahead.ok) throw unavailable();
    wipe(state);
    state = ahead.value;
    const key = await encryptionKey(state);
    if (!key.ok) throw unavailable();
    return { key: key.value, chainId: state.chainId, stand };
  } finally {
    wipe(state);
  }
}

export function createRunSeal(h: RunSealHost): RunSeal {
  return {
    async seal(text) {
      const k = await currentKey(h);
      const sealed = await sealEnvelope(k.key, { deviceId: h.deviceId(), chainId: k.chainId, stand: k.stand }, new TextEncoder().encode(text));
      if (!sealed.ok) throw unavailable();
      return Uint8Array.from(sealed.bytes).buffer;
    },
    async open(data) {
      const k = await currentKey(h);
      const bytes = new Uint8Array(data);
      const head = readEnvelopeHeader(bytes);
      if (!head.ok) return null;
      // Andere Kette oder ein früherer Stand: nie mehr zu öffnen. Ein späterer Stand als der der Tabelle: erst auffrischen.
      if (bytesToHex(head.header.chainId) !== bytesToHex(k.chainId) || head.header.stand < k.stand) return null;
      if (head.header.stand > k.stand) throw unavailable();
      const opened = await openEnvelope(k.key, bytes);
      if (!opened.ok) {
        if (opened.reason === "key") throw unavailable();
        return null;
      }
      return new TextDecoder("utf-8", { ignoreBOM: true }).decode(opened.plaintext);
    },
  };
}

/** `ok`: zurückholbar. `rotated`: nicht mehr lesbar (Schlüssel vorgedreht oder beschädigt), nur noch Verwerfen. `locked`: erst entsperren, NICHT verwerfen. */
export type BatchRunState = "ok" | "rotated" | "locked";
/** Das Protokoll eines Imports (Spec §6, A5): Zahlen je Art und die geschriebenen Ziel-Notizen (Namen nach der Ersetzung), nie ein Original. Liegt versiegelt im Lauf. */
/** `folders`: Ordner, die erst dieser Import anlegte (Zurückholen räumt die leeren weg). */
export interface ImportProtocol { profile: string; files: number; kinds: Record<string, number>; targets: string[]; folders?: string[] }

export interface BatchRun { id: string; time: number; state: BatchRunState; /** Zahl der Notizen; `null`, solange der Lauf nicht offen ist. */ files: number | null; /** Nur bei einem offenen Import-Lauf. */ protocol?: ImportProtocol }

export interface RunStore { app: App; pluginId: string; seal: RunSeal }

/** Alle Läufe, neueste zuerst. */
export async function listBatchRuns(s: RunStore): Promise<BatchRun[]> {
  const { runs } = await listRuns(s.app, { pluginId: s.pluginId, seal: s.seal });
  return runs.map((r): BatchRun => {
    const state: BatchRunState = r.sealed !== true ? "ok" : r.unavailable === true ? "locked" : "rotated";
    const protocol = state === "ok" ? (r.manifest.meta?.import as ImportProtocol | undefined) : undefined;
    return { id: r.id, time: r.time, state, files: state === "ok" ? r.manifest.entries.length : null, ...(protocol === undefined ? {} : { protocol }) };
  });
}

export type RestoreBatchResult =
  | { kind: "restored"; restored: number; /** seit dem Lauf geändert: bleiben, wie sie sind */ refused: number; failed: number }
  | { kind: "rotated" }
  | { kind: "locked" }
  | { kind: "failed" };

/** Holt einen Lauf zurück; nur Notizen, die noch so sind, wie der Lauf sie hinterlassen hat. Wirft nicht. */
export async function restoreBatchRun(s: RunStore, id: string): Promise<RestoreBatchResult> {
  try {
    const r = await restoreRun(s.app, { pluginId: s.pluginId, seal: s.seal, id });
    return { kind: "restored", restored: r.restored.length, refused: r.refused.length, failed: r.failed.length + r.skipped.length };
  } catch (e) {
    return { kind: e instanceof RunLockedError ? "rotated" : e instanceof RunUnavailableError ? "locked" : "failed" };
  }
}

/** Verwirft einen Lauf endgültig; nur auf ausdrückliche Wahl. */
export async function discardBatchRun(s: RunStore, id: string): Promise<void> {
  await discardRun(s.app, { pluginId: s.pluginId, seal: s.seal, id });
}
