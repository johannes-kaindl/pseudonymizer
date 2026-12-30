// vendored from obsidian-kit@0.173.0, src/pure/emphasis.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Zeichen, Wortgrenzen und der Unterstrich als Auszeichnung (`_x_`, `__x__`): was `transform`, die Suche nach Schreibvarianten, die Modell-Prüfung und die Kennnummern-Suche gemeinsam wissen müssen. Rein, ohne `obsidian`-Import.
import { wordRunsAfter, wordRunsBefore } from "./placeholder";
import { listReplaceableSpans, type TextRange } from "./replaceable-spans";

// ---- Zeichen und Bereiche ----------------------------------------------------------------------------------------------------------------------

// Ohne `\p{No}` (Hochzahlen, Brüche): die Nummer einer Fußnote steht direkt hinter ihrem Wort und ist eine Grenze wie ein Satzzeichen. Dieselbe Regel, nach der `findPlaceholders` den Rand liest
// (code-kit `pure/placeholder`, `wordRunsBefore` und `wordRunsAfter`): Was ersetzt wird, findet der Rückweg wieder.
const WORD_CHAR = /[\p{L}\p{Nd}\p{Nl}_]/u;
export const ALNUM = /[\p{L}\p{Nd}\p{Nl}]/u;

export function codePointBefore(text: string, index: number): string | undefined {
  if (index <= 0) return undefined;
  const low = text.charCodeAt(index - 1);
  if (low >= 0xdc00 && low <= 0xdfff && index >= 2) {
    const high = text.charCodeAt(index - 2);
    if (high >= 0xd800 && high <= 0xdbff) return text.slice(index - 2, index);
  }
  return text.charAt(index - 1);
}
export function codePointAt(text: string, index: number): string | undefined {
  if (index >= text.length) return undefined;
  const cp = text.codePointAt(index);
  return cp === undefined ? undefined : String.fromCodePoint(cp);
}
export const isWord = (ch: string | undefined): boolean => ch !== undefined && WORD_CHAR.test(ch);
export const isAlnum = (ch: string | undefined): boolean => ch !== undefined && ALNUM.test(ch);
const MARK = /\p{M}/u;
/** Variantenwähler und Tastenkappe (`ℹ️`, `1️⃣`) sind Kombinationszeichen, aber Teil eines Symbols: dahinter beginnt ein Wort. */
export const SYMBOL_MARK = /[\uFE0E\uFE0F\u20E3]/u;
const isMark = (ch: string | undefined): boolean => ch !== undefined && MARK.test(ch) && !SYMBOL_MARK.test(ch);
/** So weit liest die Wortgrenze über Kombinationszeichen hinweg; längere Folgen gelten als Grenze (die Suche bleibt linear). */
const MAX_SKIP = 32;

/** Das Zeichen vor `index`, das ein Kombinationszeichen trägt: zerlegte Schreibweise (NFD) zählt wie das zusammengesetzte Zeichen, ein Variantenwähler hinter `⚠` bleibt Satzzeichen. */
export function baseBefore(text: string, index: number): { ch: string | undefined; at: number } {
  let at = index;
  for (let step = 0; step < MAX_SKIP; step++) {
    const ch = codePointBefore(text, at);
    if (ch === undefined || !isMark(ch)) return { ch, at: at - (ch?.length ?? 0) };
    at -= ch.length;
  }
  return { ch: undefined, at };
}

/** `ranges` ohne die Löcher; beide sortiert und überlappungsfrei. */
export function subtract(ranges: readonly TextRange[], holes: readonly TextRange[]): TextRange[] {
  const out: TextRange[] = [];
  let h = 0;
  for (const r of ranges) {
    let at = r.start;
    while (h < holes.length && (holes[h]?.end ?? 0) <= at) h++;
    let k = h;
    while (k < holes.length && (holes[k]?.start ?? Infinity) < r.end) {
      const hole = holes[k];
      if (hole === undefined) break;
      if (hole.start > at) out.push({ start: at, end: hole.start });
      at = Math.max(at, hole.end);
      k++;
    }
    if (at < r.end) out.push({ start: at, end: r.end });
  }
  return out;
}

/** Liegt `[start, end)` ganz in einem Bereich? (Binäre Suche; die Bereiche sind sortiert.) */
export function inside(ranges: readonly TextRange[], start: number, end: number): boolean {
  let lo = 0;
  let hi = ranges.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((ranges[mid]?.end ?? 0) <= start) lo = mid + 1;
    else hi = mid;
  }
  const r = ranges[lo];
  return r !== undefined && r.start <= start && end <= r.end;
}

// ---- Unterstrich als Auszeichnung --------------------------------------------------------------------------------------------------------------

interface UnderscoreRun { start: number; end: number; partner: number }
/** Die Unterstrich-Folgen eines Teils, die ein echtes Markdown-Paar bilden, nach Anfang und Ende. Nur sie lesen sich als Grenze; alle anderen sind Wortzeichen. */
export interface Emphasis { byStart: ReadonlyMap<number, UnderscoreRun>; byEnd: ReadonlyMap<number, UnderscoreRun> }

const PUNCT = /[\p{P}\p{S}]/u;
const SPACE = /\s/u;
/** Wo ein Unterstrich nichts auszeichnet, obwohl dort ersetzt werden darf: Link-Text und HTML-Tag. */
const NO_EMPHASIS = /!?\[[^[\]\n]*\](?=[([])|<[^<>\n]*>/g;
/** Zeilen, die einen neuen Block beginnen: ein Paar reicht nicht über sie hinweg. */
const BLOCK_START = /^[ \t]*(?:$|[-*+>|]|\d+[.)]|#{1,6}\s)/;
const HEADING = /^[ \t]*#{1,6}\s/;

/** Die Auszeichnungs-Paare eines Teils: nur in Text-Teilen, in ersetzbaren Bereichen, Folgen bis drei Zeichen, nach den Flanken-Regeln für `_`, innerhalb eines Absatzes. Linear. */
export function emphasisOf(kind: "text" | "line" | "filename", text: string): Emphasis {
  const byStart = new Map<number, UnderscoreRun>();
  const byEnd = new Map<number, UnderscoreRun>();
  if (kind !== "text" || !text.includes("_")) return { byStart, byEnd };
  const holes = [...text.matchAll(NO_EMPHASIS)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
  const free = subtract(listReplaceableSpans(text, { wikilinkAlias: "protected" }), holes);
  const open: { start: number; end: number }[][] = [[], [], []];
  const clear = (): void => { for (const stack of open) stack.length = 0; };
  let lineStart = 0;
  for (const line of text.split("\n")) {
    if (BLOCK_START.test(line)) clear();
    let cells = false;
    for (const m of line.matchAll(/_+|\|/g)) {
      if (m[0] === "|") {
        // Tabellenzelle: ein Paar reicht nicht über `|` (nicht maskiert) hinweg.
        // Der `|` eines Wikilinks oder einer Einbettung liegt im geschützten Bereich und trennt nichts.
        if (line.charAt(m.index - 1) !== "\\" && inside(free, lineStart + m.index, lineStart + m.index + 1)) { clear(); cells = true; }
        continue;
      }
      const run = { start: lineStart + m.index, end: lineStart + m.index + m[0].length };
      if (m[0].length > 3 || !inside(free, run.start, run.end)) continue;
      let slashes = 0;
      while (text.charAt(run.start - 1 - slashes) === "\\") slashes++;
      if (slashes % 2 === 1) continue;
      const prev = codePointBefore(text, run.start);
      const next = codePointAt(text, run.end);
      const space = (c: string | undefined): boolean => c === undefined || SPACE.test(c);
      const punct = (c: string | undefined): boolean => c !== undefined && PUNCT.test(c);
      const left = !space(next) && (!punct(next) || space(prev) || punct(prev));
      const right = !space(prev) && (!punct(prev) || space(next) || punct(next));
      const stack = open[m[0].length - 1] ?? [];
      const other = right && (!left || punct(next)) ? stack.pop() : undefined;
      if (other !== undefined) {
        for (const s of open) while ((s[s.length - 1]?.start ?? -1) > other.start) s.pop();
        for (const [a, b] of [[other, run], [run, other]] as const) {
          const entry = { start: a.start, end: a.end, partner: b.start };
          byStart.set(a.start, entry);
          byEnd.set(a.end, entry);
        }
      } else if (left && (!right || punct(prev))) stack.push(run);
    }
    if (cells || HEADING.test(line)) clear();
    lineStart += line.length + 1;
  }
  return { byStart, byEnd };
}

/** Ob vor `index` ein Wort weiterläuft. Unterstriche zählen nur, wenn davor ein Buchstabe oder eine Ziffer steht (`a_|`), und nicht, wenn sie zu einem Auszeichnungs-Paar gehören (`emphasis`):
 *  dieselbe Regel, nach der `findPlaceholders` den Rand eines Platzhalters liest. Was hier Grenze ist, findet der Rückweg wieder. */
export function wordBefore(text: string, index: number, emphasis: Emphasis | undefined): boolean {
  const prev = baseBefore(text, index);
  if (prev.ch === "_") return emphasis?.byEnd.has(index) !== true && wordRunsBefore(text, prev.at + 1);
  return isWord(prev.ch);
}

/** Wie `wordBefore`, hinter `index`. Ein Kombinationszeichen gehört zum Zeichen davor: dort endet kein Wort. */
export function wordAfter(text: string, index: number, emphasis: Emphasis | undefined): boolean {
  const ch = codePointAt(text, index);
  if (isMark(ch)) return isWord(baseBefore(text, index).ch);
  if (ch === "_") return emphasis?.byStart.has(index) !== true && wordRunsAfter(text, index);
  return isWord(ch);
}

/** Der Text, wie die Erkenner ihn zusätzlich lesen: die Unterstriche echter Paare als `*`, gleich lang. Für die Erkenner ist `_` ein Wortzeichen, `_DE89…_` und `_0171 …_` fänden sie sonst nicht. Alle anderen Unterstriche bleiben. */
export function starredView(text: string, emphasis: Emphasis): string {
  let out = "";
  let at = 0;
  for (const run of [...emphasis.byStart.values()].sort((a, b) => a.start - b.start)) {
    out += text.slice(at, run.start) + "*".repeat(run.end - run.start);
    at = run.end;
  }
  return out + text.slice(at);
}

/** Steht neben der Stelle in der Sicht von `starredView` noch ein Unterstrich? Er gehört zu keinem Paar (`foo_DE89…`): ein Platzhalter dort wäre nicht mehr auffindbar. */
export const besideLoneUnderscore = (starred: string, spot: TextRange): boolean => starred.charAt(spot.start - 1) === "_" || starred.charAt(spot.end) === "_";

/** Die Folgen der Auszeichnungs-Paare neben ersetzten Stellen, jede einmal. Sie werden zu `*`: `findPlaceholders` liest `_` als Wortzeichen, `_Person_…_` fände der Rückweg nicht. `*` zeichnet in Markdown gleich aus. */
export function pairsBeside(emphasis: Emphasis, spots: readonly TextRange[]): TextRange[] {
  const hit = new Map<number, TextRange>();
  for (const s of spots) {
    for (const run of [emphasis.byEnd.get(s.start), emphasis.byStart.get(s.end)]) {
      const other = run === undefined ? undefined : emphasis.byStart.get(run.partner);
      if (run !== undefined && other !== undefined) hit.set(run.start, run).set(other.start, other);
    }
  }
  return [...hit.values()];
}

/** Wonach ein Fund gesucht wurde: ein Name (`null`), eine Anschrift oder eine Mail-Adresse. */
export type BoundaryField = null | "address" | "mail";

/** Nach dem Wort liest ein Bindestrich oder ein Adresszeichen weiter: dort endet ein ganzes Wort nicht. */
export function boundaryOk(view: string, start: number, end: number, field: BoundaryField, emphasis?: Emphasis): boolean {
  const before = codePointBefore(view, start);
  if (before !== undefined) {
    if (wordBefore(view, start, emphasis) || (field === "mail" && before === "_")) return false;
    if (before === "-" && (field === "mail" || isAlnum(baseBefore(view, start - 1).ch))) return false;
    if (field === "mail" && (before === "." || before === "%" || before === "+" || before === "@")) return false;
  }
  const after = codePointAt(view, end);
  if (after !== undefined) {
    if (wordAfter(view, end, emphasis)) return false;
    const next = codePointAt(view, end + after.length);
    if (after === "-" && (field === "mail" || isAlnum(next))) return false;
    if (field === "mail" && (after === "@" || (after === "." && isAlnum(next)))) return false;
  }
  return true;
}
