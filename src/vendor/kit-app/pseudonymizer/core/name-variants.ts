// vendored from obsidian-kit@0.173.0, src/apps/pseudonymizer/core/name-variants.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Schreibvarianten bekannter Namen für die Gesamtprüfung (Spec pseudonymisierung-im-stapel §9, Scheibe 2): „Tomas Schmitt“ zu „Thomas Schmidt“. Nur Vorschläge, nie eine Ersetzung: die Karte steht auf
// „stehen lassen“, erst „Ersetzen“ macht die Schreibung zu einem weiteren Namen des Eintrags. Rein: kein `obsidian`-Import.
//
// Geprüft werden großgeschriebene Wörter, so viele nebeneinander wie der bekannte Name Wörter hat, dazu einzeln gegen den Nachnamen einer Person. Jedes Wort muss gleich oder ähnlich sein, mindestens eines anders.
// Ähnlich (gemessen am Transkript der Tests): gleicher Klang (Kölner Phonetik) bei höchstens einem Drittel abweichender Zeichen, oder ein abweichendes Zeichen in einem Wort ab sechs, zwei in einem Wort ab neun Zeichen.
import { koelnerPhonetik } from "../../../kit/koelner-phonetik";
import { editDistance } from "../../../kit/similarity";
import { normalizeTableValue, tableEntry, tableFindValue, tableGroups, type PlaceholderTable } from "../../../kit/placeholder-table";
import type { TransformPart } from "../../../kit/pseudonymizer-source";
import { contextOf } from "./review-model";
import { boundaryOk, emphasisOf } from "../../../kit/emphasis";
import { candidateKey, viewOf, type Candidate, type Decisions, type PlanResult } from "./transform";
import type { OpenValue } from "./batch-scan";

const MIN_LENGTH = 4;
const MAX_CONTEXTS = 3;
const TITLES: ReadonlySet<string> = new Set(["dr", "prof", "herr", "herrn", "frau", "mr", "mrs", "ms"]);
// Ein Wort endet auf einem Buchstaben (oder seinem Akzent): „Schmidts’“ und „Nord-“ behalten das Zeichen am Rand nicht.
const WORD = /\p{L}(?:[\p{L}\p{M}'’-]*[\p{L}\p{M}])?/gu;

export interface KnownName { entry: string; carrier: "person" | "organisation"; text: string; words: string[] }
/** `entry` ist `null`, wenn mehrere Einträge gleich nah sind; `name` nennt sie dann alle. */
export interface NameVariant extends Candidate { variant: { entry: string | null; name: string } }
interface Span { partId: string; start: number; end: number }
interface Token { text: string; start: number; end: number }
interface Hit { entry: string | null; name: string; carrier: "person" | "organisation" }
interface Target { name: KnownName; words: readonly string[] }

/** Die Form, in der die Tabelle zwei Schreibungen für dieselbe hält (NFC, Groß und Klein, ß und ss). */
const fold = (word: string): string => normalizeTableValue(null, word);
const tokens = (text: string): Token[] => [...text.matchAll(WORD)].map((m) => ({ text: m[0], start: m.index, end: m.index + m[0].length }));
const wordsOf = (text: string): string[] => tokens(text).map((t) => fold(t.text)).filter((w) => !TITLES.has(w));

/** Die Namen der Personen und Organisationen der Tabelle, samt weiteren Schreibweisen: nur lebende Werte (nicht abgehängt, kein Konflikt), verknüpfte Einträge unter der kleinsten ID der Gruppe. */
export function knownNames(table: PlaceholderTable): KnownName[] {
  const out: KnownName[] = [];
  for (const group of tableGroups(table)) {
    const view = tableEntry(table, group[0] ?? "");
    if (view === undefined) continue;
    let entry: string | undefined;
    let carrier: "person" | "organisation" | undefined;
    for (const id of group) {
      const kind = id === view.id ? view.kind : tableEntry(table, id)?.kind;
      if (kind === "person" || kind === "organisation") { entry = id; carrier = kind; break; }
    }
    if (entry === undefined || carrier === undefined) continue;
    for (const { value, conflict } of view.values) if (value.field === null && !conflict) out.push({ entry, carrier, text: value.text, words: wordsOf(value.text) });
  }
  return out;
}

/** Der Abstand, wenn die Wörter gleich (0) oder ähnlich sind, oder `null`. */
function distance(heard: string, known: string, code: (word: string) => string): number | null {
  if (heard === known) return 0;
  const max = Math.ceil(known.length / 3);
  if (Math.min(heard.length, known.length) < MIN_LENGTH || Math.abs(heard.length - known.length) > max) return null;
  const d = editDistance(heard, known);
  if ((d === 1 && known.length >= 6) || (d === 2 && known.length >= 9)) return d;
  const k = code(known);
  return k !== "" && d <= max && code(heard) === k ? d : null;
}

/** Alles, was einmal je Tabelle gerechnet wird: die Namen, ihre Wörter und Klangcodes und die schon beantworteten Wörter. Die Tabelle ist unveränderlich. */
class Matcher {
  readonly exact = new Set<string>();
  readonly longest: number;
  private readonly vocabulary = new Set<string>();
  /** Ziele nach Wortzahl und erstem Wort. */
  private readonly byFirst = new Map<string, Target[]>();
  private readonly codes = new Map<string, string>();
  private readonly near = new Map<string, Map<string, number>>();
  private readonly answers = new Map<string, Hit | null>();

  constructor(table: PlaceholderTable) {
    let longest = 0;
    for (const name of knownNames(table)) {
      if (name.words.length === 0) continue;
      longest = Math.max(longest, name.words.length);
      this.exact.add(name.words.join(" "));
      for (const w of name.words) { this.exact.add(w); this.vocabulary.add(w); }
      const targets = [name.words];
      if (name.carrier === "person" && name.words.length > 1) targets.push(name.words.slice(-1));
      for (const words of targets) {
        const key = `${String(words.length)} ${words[0] ?? ""}`;
        const list = this.byFirst.get(key);
        if (list === undefined) this.byFirst.set(key, [{ name, words }]);
        else list.push({ name, words });
      }
    }
    this.longest = longest;
  }

  private code = (word: string): string => {
    let code = this.codes.get(word);
    if (code === undefined) this.codes.set(word, (code = koelnerPhonetik(word)));
    return code;
  };

  /** Die bekannten Wörter, die diesem gleichen oder ähneln, mit ihrem Abstand. */
  private nearTo(heard: string): Map<string, number> {
    let found = this.near.get(heard);
    if (found === undefined) {
      found = new Map();
      for (const known of this.vocabulary) {
        const d = distance(heard, known, this.code);
        if (d !== null) found.set(known, d);
      }
      this.near.set(heard, found);
    }
    return found;
  }

  /** Der nächste bekannte Name zu diesen Wörtern (Summe der Abstände), oder `null`. Sind mehrere Einträge gleich nah, wird keiner gewählt. */
  closest(heard: readonly string[]): Hit | null {
    const phrase = heard.join(" ");
    const cached = this.answers.get(phrase);
    if (cached !== undefined) return cached;
    let best = Number.POSITIVE_INFINITY;
    const hits = new Map<string, KnownName>();
    for (const first of this.nearTo(heard[0] ?? "").keys()) {
      for (const target of this.byFirst.get(`${String(heard.length)} ${first}`) ?? []) {
        let d = 0;
        for (let i = 0; i < heard.length && d <= best; i++) d += this.nearTo(heard[i] ?? "").get(target.words[i] ?? "") ?? Number.POSITIVE_INFINITY;
        if (d === 0 || d > best || d === Number.POSITIVE_INFINITY) continue;
        if (d < best) { best = d; hits.clear(); }
        if (!hits.has(target.name.entry)) hits.set(target.name.entry, target.name);
      }
    }
    const list = [...hits.values()].sort((a, b) => (a.entry < b.entry ? -1 : 1));
    const first = list[0];
    const hit: Hit | null = first === undefined ? null : { entry: list.length === 1 ? first.entry : null, name: list.map((n) => n.text).join(", "), carrier: first.carrier };
    this.answers.set(phrase, hit);
    return hit;
  }
}

const MATCHERS = new WeakMap<PlaceholderTable, Matcher>();
function matcherOf(table: PlaceholderTable): Matcher {
  let m = MATCHERS.get(table);
  if (m === undefined) MATCHERS.set(table, (m = new Matcher(table)));
  return m;
}

/** Die Stellen, an denen eine Schreibvariante steht: nur dort, wo ersetzt werden darf (nicht in Platzhaltern, Code, URL, Tag, Linkziel), frei von `covered`, ohne Ausnahmen, ohne „hier lassen“ und ohne
 *  alles, was die Tabelle kennt. Der längere Wortlaut bekommt die Stelle. */
export function findNameVariants(parts: readonly TransformPart[], table: PlaceholderTable, covered: readonly Span[], decisions: Decisions, documentKey: string): NameVariant[] {
  const matcher = matcherOf(table);
  if (matcher.longest === 0) return [];
  const out: NameVariant[] = [];
  for (const part of parts) {
    const { view, ranges } = viewOf(part);
    const emphasis = emphasisOf(part.kind, part.value);
    const all = tokens(view).filter((t) => ranges.some((r) => t.start >= r.start && t.end <= r.end));
    const taken: Span[] = covered.filter((c) => c.partId === part.id);
    for (let size = matcher.longest; size >= 1; size--) {
      for (let i = 0; i + size <= all.length; i++) {
        const run = all.slice(i, i + size);
        const first = run[0];
        const last = run[size - 1];
        if (first === undefined || last === undefined) continue;
        if (run.some((t) => !/^\p{Lu}/u.test(t.text) || TITLES.has(fold(t.text)))) continue;
        if (run.some((t, k) => k > 0 && !/^[ \t]+$/.test(view.slice(run[k - 1]?.end ?? 0, t.start)))) continue;
        if (taken.some((c) => first.start < c.end && c.start < last.end)) continue;
        // Dieselbe Wortgrenze wie die Engine: was sie nicht ersetzen würde, wird auch nicht vorgeschlagen.
        if (!boundaryOk(view, first.start, last.end, null, emphasis)) continue;
        const heard = run.map((t) => fold(t.text));
        if (matcher.exact.has(heard.join(" "))) continue;
        const hit = matcher.closest(heard);
        if (hit === null) continue;
        const value = view.slice(first.start, last.end);
        // Auch eine ausgenommene Stelle ist belegt: nach „Immer lassen“ für „Tomas Schmitt“ kommt „Schmitt“ dort nicht wieder.
        taken.push({ partId: part.id, start: first.start, end: last.end });
        if (tableFindValue(table, null, value) !== undefined || decisions.isException(value) || decisions.keepHere(documentKey, value)) continue;
        out.push({ value, kind: hit.carrier, partId: part.id, start: first.start, end: last.end, confidence: 0.3, suggestedOwner: null, variant: { entry: hit.entry, name: hit.name } });
      }
    }
  }
  const order = new Map(parts.map((p, i) => [p.id, i]));
  return out.sort((a, b) => (order.get(a.partId) ?? 0) - (order.get(b.partId) ?? 0) || a.start - b.start);
}

/** Gibt den schon gesammelten Funden (Regeln oder Modell), die einem bekannten Namen ähneln, den Hinweis darauf (`only: false`): ihre Vorgabe bleibt. */
export function markSimilar(into: ReadonlyMap<string, OpenValue>, candidates: readonly Candidate[], table: PlaceholderTable): void {
  const matcher = matcherOf(table);
  if (matcher.longest === 0) return;
  for (const c of candidates) {
    if (c.kind !== "person" && c.kind !== "organisation") continue;
    const had = into.get(candidateKey(c));
    if (had === undefined) continue;
    const heard = wordsOf(c.value);
    const hit = matcher.exact.has(heard.join(" ")) ? null : matcher.closest(heard);
    had.variant = hit === null ? undefined : { entry: hit.entry, name: hit.name, only: false };
  }
}

/** Ergänzt die Sammlung eines Dokuments um die Varianten und den Hinweis an den Funden der Erkenner (`markSimilar`). */
export function addNameVariants(into: Map<string, OpenValue>, path: string, parts: readonly TransformPart[], plan: PlanResult, table: PlaceholderTable, decisions: Decisions): void {
  if (matcherOf(table).longest === 0) return;
  markSimilar(into, plan.candidates, table);
  const covered: Span[] = [...plan.edits, ...plan.candidates];
  for (const v of findNameVariants(parts, table, covered, decisions, path)) {
    const key = candidateKey(v);
    let had = into.get(key);
    if (had === undefined) {
      had = { key, value: v.value, kind: v.kind, confidence: v.confidence, suggestedOwner: null, files: [], count: 0, contexts: [], variant: { ...v.variant, only: true } };
      into.set(key, had);
    }
    had.count++;
    if (!had.files.includes(path)) had.files.push(path);
    if (had.contexts.length < MAX_CONTEXTS) had.contexts.push({ path, ...contextOf(parts, v) });
  }
}
