// vendored from obsidian-kit@0.178.0, src/apps/pseudonymizer/obsidian/model-client.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Der Weg zum lokalen Modell (Spec pseudonymisierung-im-stapel §9): nur Endpunkte des llm-endpoint-manager auf diesem Rechner, Sampling aus `sampling-profiles` (Modus `structured`).
// Ohne lokalen Endpunkt Abbruch, nie Ausweichen: die Adresse wird an der Stelle geprüft, an der die Verbindung sie aufgelöst hat (`buildMessages`), also direkt vor dem Senden.
import type { App } from "obsidian";
import { fetchLoadedModelsAt } from "../../../kit-obsidian/backend-probe";
import { JIT_FIRST_CHUNK_TIMEOUT_MS, type SseTransport } from "../../../kit-obsidian/chat-client";
import { findEndpointManager } from "../../../kit-obsidian/endpoint-source";
import { createLlmConnection, type LlmConnection, type LlmConnectionOptions, type LlmConnectionSettings } from "../../../kit-obsidian/llm-connection";
import { createSafeRedirectRequest, type RawTransport } from "../../../kit-obsidian/safe-redirect-request";
import type { EndpointSourceResult } from "../../../kit/endpoint-source";
import { createBackendProbe } from "../../../kit/backend-probe";
import type { CapabilityFetch } from "../../../kit/capabilities";
import { authHeaders } from "../../../kit/endpoint_config";
import { errorMessage } from "../../../kit/error-message";
import { isLoopbackHost } from "../../../kit/loopback";
import { MODEL_SCHEMA, type ModelAsk } from "../core/model-check";
import type { PseudonymizerSettings } from "../core/settings";

const MAX_TOKENS = 4096;
/** Ollama reicht Modelle mit diesem Zusatz an seinen Dienst im Netz weiter. */
const REMOTE_MODEL = /[:-]cloud$/i;

function isLocalUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && isLoopbackHost(url.hostname);
  } catch {
    return false;
  }
}

const isLocalSource = (s: EndpointSourceResult): boolean =>
  s.config !== null && (s.transport === undefined || s.transport === "http") && isLocalUrl(s.config.url) && !REMOTE_MODEL.test(s.sentModel || s.model);

export interface ModelHost {
  app: App;
  pluginId: string;
  settings(): PseudonymizerSettings;
  save(): Promise<void>;
  /** Nur für Tests austauschbar. */
  transports?: LlmConnectionOptions["transports"];
  raw?: RawTransport;
}

/** Warum die Anfrage gar nicht erst beim Modell ankam (Weiterleitung, kein Weg ohne sie). */
type Blocked = "redirected" | "needs-desktop";

/** Der einzige Weg zum Modell: `createSafeRedirectRequest` (Node `http` am Desktop) folgt keiner Weiterleitung auf einen anderen Ursprung, BEVOR etwas dorthin geht, und braucht kein CORS. XHR folgte 307/308 selbst, und
 *  `requestUrl` (auch als Ersatzweg) sagt nicht, wohin es ging. Ohne Node (Telefon) wird nichts gesendet. Die Antwort kommt als Ganzes an; ein Abbruch verwirft sie nur. */
function noRedirectTransport(raw: RawTransport | undefined, blocked: (why: Blocked) => void): SseTransport {
  const send = createSafeRedirectRequest({ always: true, crossOrigin: "refuse", withoutNode: "refuse", hopTimeoutMs: JIT_FIRST_CHUNK_TIMEOUT_MS, ...(raw ? { transport: raw } : {}) });
  return {
    postStream: (url, body, headers, onChunk, signal) => new Promise<number>((resolve, reject) => {
      const aborted = (): Error => { const e = new Error("aborted"); e.name = "AbortError"; return e; };
      if (signal.aborted) { reject(aborted()); return; }
      const onAbort = (): void => { reject(aborted()); };
      signal.addEventListener("abort", onAbort, { once: true });
      send({ url, method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body), throw: false }).then(
        (res) => {
          signal.removeEventListener("abort", onAbort);
          if (signal.aborted) return;
          onChunk(res.text);
          resolve(res.status);
        },
        (e: unknown) => {
          signal.removeEventListener("abort", onAbort);
          const message = errorMessage(e);
          // Die Meldungen des Kit-Bausteins (`safe-redirect-request`, mit Test festgehalten).
          if (/^redirect |redirects$/.test(message)) blocked("redirected");
          else if (message.includes("needs the desktop app")) blocked("needs-desktop");
          reject(e instanceof Error ? e : new Error(message));
        },
      );
    }),
  };
}

/** Servertyp und geladene Modelle erfragt die Verbindung selbst, auch bei ausgeschalteter Prüfung. Gefragt wird nur ein Endpunkt auf diesem Rechner, und wie bei der Anfrage folgt nichts einer Weiterleitung auf einen anderen
 *  Ursprung (die Vorgabe des Kits nähme ohne Schlüssel `requestUrl`). `null` heißt unbekannt. */
function localProbes(raw: RawTransport | undefined): Pick<LlmConnectionOptions, "backendOf" | "loadedModels"> {
  const send = createSafeRedirectRequest({ always: true, crossOrigin: "refuse", withoutNode: "refuse", ...(raw ? { transport: raw } : {}) });
  const ask: CapabilityFetch = async ({ method = "GET", ...req }) => {
    const res = await send({ ...req, method, throw: false });
    if (res.status < 200 || res.status >= 300) return null;
    try { return { json: res.json as unknown }; } catch { return null; }
  };
  // Je Schlüssel eine eigene Instanz, wie `createObsidianBackendProbe`: eine laufende Abfrage behält ihren Schlüssel, und das „unbekannt“ eines falschen verdeckt nichts.
  const byKey = new Map<string, ReturnType<typeof createBackendProbe>>();
  const probeFor = (apiKey: string): ReturnType<typeof createBackendProbe> => {
    let probe = byKey.get(apiKey);
    if (probe === undefined) byKey.set(apiKey, (probe = createBackendProbe((req) => ask({ ...req, headers: { ...authHeaders(apiKey, { url: req.url }), ...req.headers } }))));
    return probe;
  };
  return {
    backendOf: (cfg) => (isLocalUrl(cfg.url) ? probeFor(cfg.apiKey?.trim() ?? "")(cfg.url, cfg.model ?? "") : Promise.resolve(null)),
    loadedModels: (cfg) => (isLocalUrl(cfg.url) ? fetchLoadedModelsAt(cfg.url, cfg.apiKey, { fetch: ask }) : Promise.resolve(null)),
  };
}

export function createModelConnection(host: ModelHost, getSettings: () => LlmConnectionSettings = () => storedSettings(host), blocked: (why: Blocked) => void = () => undefined): LlmConnection {
  return createLlmConnection({
    app: host.app,
    pluginId: host.pluginId,
    caller: host.pluginId,
    capability: "chat",
    mode: "structured",
    maxTokens: MAX_TOKENS,
    truncated: "error",
    managerOnly: true,
    strictChoice: true,
    // `redact` bleibt bei der Vorgabe, nie `WIDE_REDACT_RULES`: Das Modell soll in diesem Text Personendaten finden, und was geschwärzt ist, findet es nicht. Der Text geht nur an lokale Endpunkte.
    getSettings,
    persist: async (patch) => {
      const s = host.settings();
      if (patch.choice !== undefined) s.modelChoice = patch.choice;
      if (patch.request !== undefined) s.modelRequest = patch.request;
      await host.save();
    },
    transports: { http: noRedirectTransport(host.raw, blocked), fallback: "none", ...host.transports },
    ...localProbes(host.raw),
  });
}

function storedSettings(host: ModelHost): LlmConnectionSettings {
  const s = host.settings();
  return { endpoints: [], choice: s.modelChoice, request: s.modelRequest };
}

/** Ohne gewählten Endpunkt gilt der erste lokale des Managers, nicht dessen Automatik (die auch ein fremder Rechner sein kann). */
function localChoice(host: ModelHost): LlmConnectionSettings {
  const stored = storedSettings(host);
  if (stored.choice?.endpointId !== undefined) return stored;
  const first = findEndpointManager(host.app)?.list({ capability: "chat" }).find((e) => e.enabled && (e.transport === undefined || e.transport === "http") && isLocalUrl(e.url));
  return first === undefined ? stored : { ...stored, choice: { ...stored.choice, endpointId: first.id } };
}

class NotLocal extends Error {}

export function createModelAsk(host: ModelHost): ModelAsk {
  let blocked: Blocked | null = null;
  const connection = createModelConnection(host, () => localChoice(host), (why) => { blocked = why; });
  return async (messages, signal) => {
    try {
      blocked = null;
      const res = await connection.complete(
        { buildMessages: (source) => { if (!isLocalSource(source)) throw new NotLocal(); return messages; } },
        { responseSchema: { schema: MODEL_SCHEMA as unknown as Record<string, unknown>, name: "findings" }, restoreContent: "json", ...(signal ? { signal } : {}) },
      );
      // `blocked` setzt der Transport während `complete`; TypeScript sieht das nicht.
      const why = blocked as Blocked | null;
      if (why !== null) return { ok: false, reason: why };
      if (res.ok) return { ok: true, text: res.content };
      return { ok: false, reason: res.kind === "no-endpoint" ? "no-local-endpoint" : "request-failed" };
    } catch (e) {
      return { ok: false, reason: e instanceof NotLocal ? "no-local-endpoint" : "request-failed" };
    }
  };
}
