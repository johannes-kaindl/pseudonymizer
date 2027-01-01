// vendored from obsidian-kit@0.178.0, src/apps/pseudonymizer/core/model-check.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Die Modell-Schicht (Spec pseudonymisierung-im-stapel §9 Scheibe 3): ein lokales Modell liest den BEREITS tokenisierten Text und nennt unbekannte Namen und Kennungen Dritter als JSON.
// Rein: kein `obsidian`-Import. Nichts wird hier geschrieben; jeder Fund geht als offener Wert in die Gesamtprüfung, höchstens drei Runden.
import type { TransformPart } from "../../../kit/pseudonymizer-source";
import { extractJsonCandidates } from "../../../kit/llm-json";
import { findPlaceholders } from "../../../kit/placeholder";
import type { PlaceholderTable } from "../../../kit/placeholder-table";
import { validateInput, type ObjectSchema } from "../../../kit/validate-input";
import { addOpenValues, type OpenValue } from "./batch-scan";
import { buildPatternSet, PATTERN_KINDS, startPatternRun, type PatternHost } from "./patterns";
import { emphasisOf, wordAfter, wordBefore } from "../../../kit/emphasis";
import { markSimilar } from "./name-variants";
import { candidateKey, decisionsOf, type Answer, type Candidate, type CandidateKind } from "./transform";

export const MODEL_ROUNDS = 3;
/** Zeichen je Anfrage: längere Texte gehen in Stücken an Zeilengrenzen. */
const CHUNK_CHARS = 6000;
const MAX_VALUE_CHARS = 200;
/** Vorgeschlagene Muster je Antwort: mehr sind kein Nummernformat mehr, sondern Rauschen. */
const MAX_PROPOSALS = 10;
const CONFIDENCE = 0.3;

const FINDING: ObjectSchema = {
  type: "object",
  properties: {
    text: { type: "string", minLength: 1 },
    kind: { type: "string", enum: [...PATTERN_KINDS] },
    reason: { type: "string" },
    regex: { type: "string" },
  },
  required: ["text", "kind"],
};

/** Was das Modell antworten soll (auch als `response_format`, wo der Server es kann). */
export const MODEL_SCHEMA: ObjectSchema = { type: "object", properties: { findings: { type: "array", items: { ...FINDING, type: "object" } } }, required: ["findings"] };

const SYSTEM = [
  "You find personal data of third parties that is still written in clear in a text (German or English).",
  "Known values are already replaced by placeholders such as Person_k3x9m2ab7q, Organisation_…, Mail_…, Telefon_…, Adresse_…, IBAN_…, Nummer_…. Never report a placeholder.",
  'Report every remaining name of a person or organisation, mail address, phone number, postal address, IBAN and personal identification number. "text" is copied character by character from the text.',
  'For a structured value with a fixed number format you may add "regex": a JavaScript expression for that format only, without flags and line breaks.',
  'Answer with JSON only: {"findings":[{"text":"…","kind":"person|organisation|mail|phone|address|iban|number","reason":"…"}]}. No findings: {"findings":[]}.',
].join("\n");

export type ModelFailure = "no-local-endpoint" | "request-failed" | "bad-response" | "redirected" | "needs-desktop";
export type ModelReply = { ok: true; text: string } | { ok: false; reason: ModelFailure };
export interface ModelMessage { role: "system" | "user"; content: string }
/** Fragt das Modell; `signal` bricht ab. */
export type ModelAsk = (messages: readonly ModelMessage[], signal: AbortSignal | undefined) => Promise<ModelReply>;

/** Eine Notiz (oder Quelldatei) im tokenisierten Stand. `key` ist ihr Dokument-Schlüssel. */
export interface ModelDocument { key: string; parts: readonly TransformPart[] }

export interface ModelRoundDeps {
  /** Die tokenisierten Texte nach dem jetzigen Stand der Tabelle; `withheld`: Dokumente, die nicht an das Modell gehen, weil sie noch Klartext oder offene Funde tragen. */
  documents(): Promise<{ docs: ModelDocument[]; withheld: number }>;
  ask: ModelAsk;
  table(): PlaceholderTable | null;
  /** Das Prüffenster; `null`: abgebrochen. */
  review(open: readonly OpenValue[], table: PlaceholderTable): Promise<Map<string, Answer> | null>;
  apply(open: readonly OpenValue[], answers: ReadonlyMap<string, Answer>): Promise<{ ok: true } | { ok: false; reason: string }>;
  now?: () => number;
  patternHost?: PatternHost;
  signal?: AbortSignal;
  onRound?(round: number, done: number, total: number): void;
}

export type ModelRoundsResult =
  /** `limit`: auch die dritte Runde brachte Neues, ein weiterer Lauf kann noch etwas finden. */
  | { kind: "done" | "limit"; rounds: number; found: number; withheld: number }
  | { kind: "failed"; reason: ModelFailure }
  | { kind: "decide-failed"; reason: string }
  | { kind: "cancelled" };

interface Finding { text: string; kind: CandidateKind; regex?: string }

/** Das erste JSON der Antwort, das dem Schema genügt; `null`: keines. */
function readFindings(raw: string): Finding[] | null {
  const found = extractJsonCandidates(raw);
  if (!found.ok) return null;
  for (const value of found.values) {
    const checked = validateInput(MODEL_SCHEMA, value, { unknownFields: "ignore" });
    if (checked.ok) return (checked.value as { findings: Finding[] }).findings;
  }
  return null;
}

/** Stücke an Zeilengrenzen; eine überlange Zeile wird hart geteilt. */
function chunksOf(parts: readonly TransformPart[]): string[] {
  const out: string[] = [];
  let current = "";
  const flush = (): void => { if (current.trim() !== "") out.push(current); current = ""; };
  for (const part of parts) {
    for (const line of part.value.split("\n")) {
      for (let at = 0; at === 0 || at < line.length; at += CHUNK_CHARS) {
        const piece = line.slice(at, at + CHUNK_CHARS);
        if (current.length + piece.length + 1 > CHUNK_CHARS) flush();
        current += current === "" ? piece : `\n${piece}`;
      }
    }
  }
  flush();
  return out;
}

const WORD = /[\p{L}\p{N}_]/u;

/** Die wörtlichen Stellen von `value` in den Teilen: nicht mitten in einem Wort und nicht in einem Platzhalter. */
function occurrences(doc: ModelDocument, value: string, kind: CandidateKind): Candidate[] {
  const out: Candidate[] = [];
  // Das Modell antwortet meist zusammengesetzt, der Text kann zerlegt sein: gesucht wird in beiden Schreibweisen.
  const forms = new Set([value, value.normalize("NFC"), value.normalize("NFD")]);
  for (const part of doc.parts) {
    const taken = findPlaceholders(part.value);
    const emphasis = emphasisOf(part.kind, part.value);
    for (const form of forms) {
      for (let at = part.value.indexOf(form); at >= 0; at = part.value.indexOf(form, at + 1)) {
        const end = at + form.length;
        // Dieselbe Wortgrenze wie die Engine bei markierten Stellen.
        if (WORD.test(form[0] ?? "") && wordBefore(part.value, at, emphasis)) continue;
        if (WORD.test(form.normalize("NFC").slice(-1)) && wordAfter(part.value, end, emphasis)) continue;
        if (taken.some((p) => at < p.end && end > p.start)) continue;
        out.push({ value: form, kind, partId: part.id, start: at, end, confidence: CONFIDENCE, suggestedOwner: null });
      }
    }
  }
  return out;
}

const usable = (value: string): boolean => value.length >= 2 && value.length <= MAX_VALUE_CHARS && !value.includes("\n") && findPlaceholders(value).length === 0;

/** Ein vorgeschlagenes Muster geht durch dieselben Prüfungen wie die Muster-Datei (Risikoregeln, Wachstum, Testkorpus) und läuft im Worker mit hartem Abbruch; seine Treffer sind Funde wie andere. */
async function proposalHits(finding: Finding, docs: readonly ModelDocument[], deps: ModelRoundDeps): Promise<Finding[]> {
  const set = buildPatternSet(JSON.stringify({ patterns: [{ name: "model", kind: finding.kind, regex: finding.regex }] }), deps.now ?? Date.now, deps.patternHost);
  const rule = set.rules[0];
  if (rule === undefined) return [];
  const out: Finding[] = [];
  for (const doc of docs) {
    for (const part of doc.parts) {
      const found = await startPatternRun(set)(part.value);
      // Unvollständig gelesen (Frist, zu viele Treffer): das Muster zählt nicht.
      if (!found.complete) return [];
      for (const hit of found.hits) out.push({ text: part.value.slice(hit.start, hit.end), kind: hit.kind });
    }
  }
  return out;
}

const aborted = (deps: ModelRoundDeps): boolean => deps.signal?.aborted === true;

/** Eine Runde: alle Dokumente fragen und die neuen offenen Werte sammeln. */
async function collectRound(docs: readonly ModelDocument[], round: number, asked: ReadonlySet<string>, table: PlaceholderTable, deps: ModelRoundDeps): Promise<{ open: OpenValue[] } | { failed: ModelFailure } | null> {
  const open = new Map<string, OpenValue>();
  const decisions = decisionsOf(table);
  const findings: Finding[] = [];
  const proposals = new Map<string, Finding>();
  for (const [i, doc] of docs.entries()) {
    for (const chunk of chunksOf(doc.parts)) {
      if (aborted(deps)) return null;
      const reply = await deps.ask([{ role: "system", content: SYSTEM }, { role: "user", content: chunk }], deps.signal);
      if (aborted(deps)) return null;
      if (!reply.ok) return { failed: reply.reason };
      const read = readFindings(reply.text);
      if (read === null) return { failed: "bad-response" };
      findings.push(...read);
      for (const f of read) if (f.regex !== undefined && f.regex !== "" && proposals.size < MAX_PROPOSALS) proposals.set(`${f.kind} ${f.regex}`, f);
    }
    deps.onRound?.(round, i + 1, docs.length);
  }
  for (const p of proposals.values()) findings.push(...(await proposalHits(p, docs, deps)));
  const seen = new Set<string>();
  for (const f of findings) {
    const value = f.text.trim();
    const key = candidateKey({ kind: f.kind, value });
    if (!usable(value) || seen.has(key) || asked.has(key) || decisions.isException(value)) continue;
    seen.add(key);
    for (const doc of docs) {
      if (decisions.keepHere(doc.key, value)) continue;
      const places = occurrences(doc, value, f.kind);
      addOpenValues(open, doc.key, doc.parts, places);
      markSimilar(open, places, table);
    }
  }
  return { open: [...open.values()] };
}

/** Modell fragen, Funde bestätigen lassen, neu tokenisieren, wieder fragen: bis nichts Neues kommt, höchstens `MODEL_ROUNDS` Runden. */
export async function runModelRounds(deps: ModelRoundDeps): Promise<ModelRoundsResult> {
  const asked = new Set<string>();
  let found = 0;
  let withheld = 0;
  for (let round = 1; ; round++) {
    const source = await deps.documents();
    withheld = source.withheld;
    const table = deps.table();
    if (table === null) return { kind: "decide-failed", reason: "locked" };
    deps.onRound?.(round, 0, source.docs.length);
    const result = await collectRound(source.docs, round, asked, table, deps);
    if (result === null) return { kind: "cancelled" };
    if ("failed" in result) return { kind: "failed", reason: result.failed };
    if (result.open.length === 0) return { kind: "done", rounds: round, found, withheld };
    const answers = await deps.review(result.open, table);
    if (answers === null) return { kind: "cancelled" };
    const applied = await deps.apply(result.open, answers);
    if (!applied.ok) return { kind: "decide-failed", reason: applied.reason };
    for (const o of result.open) asked.add(o.key);
    found += result.open.length;
    if (round === MODEL_ROUNDS) return { kind: "limit", rounds: round, found, withheld };
  }
}
