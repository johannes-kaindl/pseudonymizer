// vendored from obsidian-kit@0.161.7, src/apps/pseudonymizer/core/patterns.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Die Muster-Datei (Spec pseudonymisierung-im-stapel §6, Anforderung B2): eigene Regex für strukturierte Daten aus einer JSON-Datei im Vault. Rein: kein `obsidian`-Import.
// Die Datei enthält Muster, nie Werte. Format: { "version": 1, "patterns": [ { "name": "Customer number", "kind": "phone", "regex": "KD-\\d{6}", "flags": "i" } ] }
//
// Zwei Zeitpunkte:
//  - Laden (`buildPatternSet`): jedes Muster muss durch die statischen Risikoregeln, die Probe (`probeRisky`), einen Wachstumstest auf langen feindlichen Zeilen und den erfundenen Testkorpus
//    (zu breit: trifft den leeren Text oder zu viel). Abgelehnte Muster laufen nicht und stehen mit Grund in den Einstellungen.
//  - Lauf (`startPatternRun`): im Worker (`web/regex-worker`), zeilenweise, mit Deckel je Zeile (`maxLineChars`) und Zeitbudget je Plan. Was nicht ganz gelesen wurde, heißt `complete: false` und NIE „nichts gefunden“.
import { compileRule, type RegexRule } from "../../../kit/regex-compile";
import { runRule } from "../../../kit/regex-execute";
import { probeGrowth } from "../../../kit/regex-probe";
import { probeRelaxations, type ProbeKind } from "../../../kit/regex-relax";
import { matchInWorker, type RegexWorkerOptions } from "../../../kit/regex-worker";
import { isRecord } from "../../../kit/is-record";
import type { CandidateKind } from "./transform";

export const PATTERN_LIMITS = {
  /** Längere Zeilen werden nicht gelesen: die Notiz gilt als nicht vollständig geprüft. */
  maxLineChars: 4000,
  /** Zeitbudget aller Muster über alle Teile eines Plans. */
  runBudgetMs: 1500,
  /** Treffer je Muster und Teil; mehr heißt unvollständig. */
  maxHits: 1000,
  maxPatterns: 50,
  maxFileChars: 65_536,
  /** Laden: längste Zeit EINES Laufs über eine feindliche Zeile und aller Läufe eines Musters. */
  sampleBudgetMs: 100,
  patternBudgetMs: 1000,
  /** Laden: mehr Treffer im Testkorpus (oder mehr als ein Zwanzigstel seiner Zeichen) heißt zu breit. */
  maxCorpusHits: 8,
} as const;

/** Die Meldung der Engine, wenn ein Text nicht ganz geprüft wurde (`ApiError.error` ist `deferred`: der Aufrufer schreibt nichts). */
export const UNCHECKED_MESSAGE = "the text could not be checked completely with the pattern file";

export const PATTERN_KINDS: readonly CandidateKind[] = ["person", "organisation", "mail", "phone", "address", "iban", "number"];

/** Erfundener Text ohne eigene Kennungen, mit gewöhnlichen Wörtern und Zahlen: was hier oft trifft, trifft in jeder Notiz. */
export const TEST_CORPUS = [
  "Am 3. Mai 2026 um 14:30 Uhr trafen sich 12 Leute in Raum 204 im zweiten Stock.",
  "Die Planung umfasst 45 Seiten, Version 2.1, mit 7 offenen Punkten und 3 Anhängen.",
  "Bitte bis Freitag die Rückmeldung schicken; der Entwurf liegt im Ordner der Gruppe.",
  "The meeting on 2026-06-18 moved to 9:15, about 30 minutes later than planned.",
  "Budget: 1200 Euro für Material, 350 Euro für Verpflegung, Rest 80 Euro.",
  "- [ ] Protokoll abschließen (siehe Kapitel 4, Absatz 2)",
  "## Nächste Schritte",
  "We agreed to review chapter 5 and the list of 18 open questions next week.",
  "Temperatur 21 Grad, Dauer 90 Minuten, Teilnahme 64 Prozent.",
  "Die Vorlage wurde mit 9 Stimmen angenommen, 2 Enthaltungen, keine Gegenstimme.",
  "datum: 2026-03-09, seite 17 von 40",
  "Kurze Notiz ohne weitere Angaben.",
].join("\n");

export type RejectReason = "format" | "kind" | "flags" | "syntax" | "risky" | "multiline" | "too-slow" | "too-broad" | "limit";
export type PatternFileError = "missing" | "too-large" | "invalid-json" | "format";

export interface AcceptedPattern {
  name: string;
  kind: CandidateKind;
  re: RegExp;
  /** Lockerungen (`probeRelaxations`), mit denen das Muster im Testkorpus zu breit würde: ein Hinweis, keine Ablehnung. */
  nearlyBroad: ProbeKind[];
}

export interface PatternSet {
  rules: AcceptedPattern[];
  rejected: { name: string; reason: RejectReason }[];
  /** Die Datei selbst gilt nicht: dann ist KEIN Text vollständig geprüft. */
  fileError: PatternFileError | null;
  now: () => number;
  /** Ersatz für Worker und Zeitgeber (Tests); ohne Angabe ein Blob-Worker und die Zeitgeber des Fensters. */
  host?: PatternHost;
}

export type PatternHost = Pick<RegexWorkerOptions, "makeWorker" | "timers">;

export const failedPatternSet = (fileError: PatternFileError, now: () => number): PatternSet => ({ rules: [], rejected: [], fileError, now });

const ALLOWED_FLAGS = /^[imsu]*$/;
function judge(raw: unknown, index: number, now: () => number): AcceptedPattern | { name: string; reason: RejectReason } {
  const r = isRecord(raw) ? raw : {};
  const name = typeof r.name === "string" && r.name.trim() !== "" ? r.name.trim().slice(0, 80) : `#${String(index + 1)}`;
  const no = (reason: RejectReason): { name: string; reason: RejectReason } => ({ name, reason });
  if (typeof r.regex !== "string" || r.regex === "" || r.regex.length > 500 || (r.flags !== undefined && typeof r.flags !== "string")) return no("format");
  const kind = PATTERN_KINDS.find((k) => k === r.kind);
  if (kind === undefined) return no("kind");
  const flags = typeof r.flags === "string" ? r.flags : "";
  if (!ALLOWED_FLAGS.test(flags)) return no("flags");
  // Der Lauf liest zeilenweise: ein Muster über Zeilen fände nie etwas.
  if (r.regex.includes("\\n")) return no("multiline");
  const rule: RegexRule = { regex: r.regex, flags };
  const compiled = compileRule(rule);
  if (!compiled.ok) return no(compiled.kind);
  const re = compiled.re;
  // Wachstumstest (`probeGrowth`): beim Laden auf dem eigenen Faden, der Lauf selbst im Worker.
  const growth = probeGrowth(rule, { now, sampleBudgetMs: PATTERN_LIMITS.sampleBudgetMs, patternBudgetMs: PATTERN_LIMITS.patternBudgetMs, maxLineChars: PATTERN_LIMITS.maxLineChars, corpus: TEST_CORPUS });
  if (!growth.ok) return no("too-slow");
  re.lastIndex = 0;
  if (re.exec("")?.[0] === "") return no("too-broad");
  const res = runRule(TEST_CORPUS, re, "$&", false, { budgetMs: PATTERN_LIMITS.patternBudgetMs, now, maxHits: PATTERN_LIMITS.maxCorpusHits });
  if (res.timedOut) return no("too-slow");
  const covered = res.hits.reduce((n, h) => n + h.matched.length, 0);
  if (res.tooMany || covered * 20 > TEST_CORPUS.length || res.hits.some((h) => h.matched === "")) return no("too-broad");
  const nearlyBroad = probeRelaxations({ ...rule, replacement: "$&" }, TEST_CORPUS, { budgetMs: PATTERN_LIMITS.sampleBudgetMs, now, maxHits: PATTERN_LIMITS.maxCorpusHits })
    .filter((f) => f.line === null).map((f) => f.kind);
  return { name, kind, re, nearlyBroad };
}

/** Liest und prüft den Inhalt der Muster-Datei. Wirft nicht. */
export function buildPatternSet(content: string, now: () => number, host?: PatternHost): PatternSet {
  if (content.length > PATTERN_LIMITS.maxFileChars) return failedPatternSet("too-large", now);
  let data: unknown;
  try { data = JSON.parse(content.replace(/^\uFEFF/, "")); } catch { return failedPatternSet("invalid-json", now); }
  if (!isRecord(data) || !Array.isArray(data.patterns) || (data.version !== undefined && data.version !== 1)) return failedPatternSet("format", now);
  const set: PatternSet = { rules: [], rejected: [], fileError: null, now, ...(host === undefined ? {} : { host }) };
  data.patterns.forEach((raw: unknown, i) => {
    if (i >= PATTERN_LIMITS.maxPatterns) {
      set.rejected.push({ name: `#${String(i + 1)}`, reason: "limit" });
      return;
    }
    const r = judge(raw, i, now);
    if ("reason" in r) set.rejected.push(r);
    else set.rules.push(r);
  });
  return set;
}

export interface PatternHit { start: number; end: number; kind: CandidateKind }
export interface PatternFound { hits: PatternHit[]; complete: boolean }

const lineLength = (line: string): number => (line.endsWith("\r") ? line.length - 1 : line.length);

/** Ein Lauf über die Teile EINES Plans: das Zeitbudget gilt für alle zusammen. Die Muster laufen im Worker, der nach der Frist beendet wird; ein gerissenes Budget, zu viele Treffer oder ein Worker,
 *  der nicht startet, ergeben `complete: false` ohne Treffer. Kein Rückfall auf den Faden des Fensters. `complete: false`: der Text ist nicht ganz gelesen, die Treffer sagen nichts über den Rest. */
export function startPatternRun(set: PatternSet): (text: string) => Promise<PatternFound> {
  const deadline = set.now() + PATTERN_LIMITS.runBudgetMs;
  return async (text) => {
    if (set.fileError !== null) return { hits: [], complete: false };
    if (set.rules.length === 0) return { hits: [], complete: true };
    const timeoutMs = deadline - set.now();
    if (timeoutMs <= 0) return { hits: [], complete: false };
    // Zu lange Zeilen gehen nicht an den Worker; gleich viele leere Zeilen halten die Stellen des übrigen Textes.
    let skipped = false;
    const read = text.split("\n").map((line) => {
      if (lineLength(line) <= PATTERN_LIMITS.maxLineChars) return line;
      skipped = true;
      return "\n".repeat(line.length);
    }).join("\n");
    const res = await matchInWorker(read, set.rules.map((r) => ({ source: r.re.source, flags: r.re.flags })), {
      timeoutMs, maxHits: PATTERN_LIMITS.maxHits * set.rules.length, ignoreTrailingCr: true, ...set.host,
    });
    if (!res.complete) return { hits: [], complete: false };
    const hits: PatternHit[] = [];
    const counts = new Map<number, number>();
    let tooMany = false;
    for (const m of res.matches) {
      const n = (counts.get(m.pattern) ?? 0) + 1;
      counts.set(m.pattern, n);
      const rule = set.rules[m.pattern];
      if (n > PATTERN_LIMITS.maxHits) tooMany = true;
      else if (rule !== undefined && m.end > m.start) hits.push({ start: m.start, end: m.end, kind: rule.kind });
    }
    return { hits, complete: !skipped && !tooMany && set.now() <= deadline };
  };
}
