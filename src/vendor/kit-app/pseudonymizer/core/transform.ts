// vendored from obsidian-kit@0.172.0, src/apps/pseudonymizer/core/transform.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Planen und Ausführen von `transform` (Bauplan Aufgabe 13; Spec 8.1, 8.4, 8.7). Rein: kein `obsidian`-Import, keine Zeit, kein Zufall (IDs kommen von außen).
//
// Zwei Schritte, getrennt, damit der zweite in der Warteschlange der Gerätedatei auf dem frischen Stand laufen kann:
//  1. `planTransform` liest die Anfrage und die Tabelle und sagt, was an welcher Stelle steht: bekannte Werte (ersetzt ohne Rückfrage), offene Kandidaten (brauchen eine Antwort).
//     Es ändert nichts.
//  2. `applyPlan` nimmt die Antworten zu den Kandidaten, legt neue Einträge an (in einer Kopie der Tabelle) und setzt die Texte zusammen.
//
// Woher die Fundstellen kommen: die Erkenner aus `pii-detect` (eine Liste mit gleicher Signatur, Spec 8.4 letzter Satz), die bekannten Formen der Tabelle (ganzes Wort), die Werte
// der `entities` und die `keep`-Werte des Aufrufers (diese nur als Sperre für genau diese Stelle). Sie überlappen sich; der längere gewinnt,
// bei Gleichstand der sicherere (`keep` vor bekannt vor Erkenner hoch, mittel, niedrig), angewendet von rechts nach links (`applyEdits` des Kits).
//
// Ein längerer Treffer gewinnt auch gegen einen `keep`-Wert, der in ihm steckt (K2a, entschieden): `keep: ["Max Mustermann"]` und eine bekannte Organisation `Max Mustermann GmbH` sind verschiedene Werte, die Organisation wird ersetzt;
// wer sie behalten will, nimmt sie selbst in `keep`.
//
// Was nie ersetzt wird: Code, Link-Ziele, URLs, Tags, Kommentare, Mathe (`replaceable-spans`, nur das Ziel von `mailto:` ist frei, Spec 8.4) und Platzhalter, die schon im Text stehen
// (ein zweiter Lauf über denselben Text darf „Person“ in `Person_k3x9m2ab7q` nicht als Namen lesen).
//
// Dateinamen [Plan, Entscheidung des Bau-Masters]: Ein Platzhalter in einem Dateinamen muss von `findPlaceholders` wiedergefunden werden, und die Spec verlangt als Grenze ein Zeichen, das kein
// Buchstabe, keine Ziffer und kein Unterstrich ist. Deshalb gilt für `kind: "filename"`:
//  - die Endung (ab dem letzten Punkt, wenn danach nur Buchstaben und Ziffern bis zu fünf Zeichen folgen) wird nie ersetzt und nie gelesen;
//  - `_` und `-` trennen beim Lesen wie ein Leerzeichen (`Rechnung_max@example.org.pdf` und `Rechnung-max@example.org.pdf` tragen dieselbe bekannte Adresse);
//  - eine UNBEKANNTE Adresse wird gierig gelesen (`greedyMails`, Entscheidung Johannes 2026-11-25): `-` und `_` gehören dort zum lokalen Teil wie im Mail-Muster des Kits, ein Wort davor verschwindet mit
//    (`Rechnung-max@example.org.pdf` wird EIN Kandidat `Rechnung-max@example.org`; zu viel ersetzen ist der ungefährliche Fehler, ein stehen gebliebenes `hans-` wäre ein Stück eines Werts);
//  - steht neben einer ersetzten Stelle ein Unterstrich, wird dieser Unterstrich ein Bindestrich (sonst wäre der Platzhalter ein Teil eines längeren Wortes).
//  - ein bekannter Wert, ein Wert aus dem Mail-Kopf und ein `keep`-Wert mit `_` oder `-` (`Hans-Peter Muster`, `max-muster@example.org`) wird zusätzlich in seiner Dateinamenform gesucht
//    und auf den Wert der Tabelle zurückgeführt (Welle 37).
// Grenzen: Der Rückweg eines BEKANNTEN Werts ist nicht byte-gleich (gemessen Welle 38): ein Unterstrich neben der Stelle kommt als Bindestrich zurück, und im Wert steht die Schreibweise der Tabelle
// (`Rechnung_Max_Mustermann.pdf` kommt als `Rechnung-Max Mustermann.pdf` zurück, `Rechnung_max@example.org.pdf` mit bekannter Adresse als `Rechnung-max@example.org.pdf`); `restore` kennt die Art des Teils nicht.
// Eine unbekannte Adresse kommt byte-gleich zurück, weil das Wort davor im Wert steckt. Bei einer unbekannten Adresse verschwindet ein Wort vor dem Bindestrich
// mit im Platzhalter. Eine bekannte Adresse (Tabelle, Mail-Kopf, `keep`) geht vor und ersetzt nur sich selbst: mit bekannter `max@example.org` bleibt in `hans-max@example.org.pdf` `hans-` stehen. Ein Dateiname ist keine
// Markdown-Zeile: Links, Tags und Code werden dort nicht geschützt.
// Restfälle der gierigen Lesung (Welle 38, benannt): Steht ein Platzhalter direkt vor dem `@` (`Person_…_2@example.com.pdf`) oder eine zweite Domain direkt hinter der ersten (`x@example.com@example.org.pdf`),
// bleibt die Domain dahinter stehen; sie trägt kein Stück eines lokalen Teils. Reicht eine Nummer bis an das `@` (`030-1234567@example.com`), wird die ganze Folge ein Mail-Wert; wer ihn „hier lassen“ beantwortet,
// lässt die Nummer darin mit stehen, auch wenn die Tabelle sie kennt (die längere Stelle gewinnt beim Planen).
//
// Zeichen am Rand eines Namens (`„Zwirner Kestrel“`, `Kestrel!`): Der Wert wird gefunden, wie er dasteht. Ist er ohne den Rand sicher ein Name (`trimmedName`), gilt er auch so, und ein neuer Eintrag entsteht ohne
// den Rand. Steht in der Tabelle schon ein Wert mit Rand, kommt er auf dem Rückweg mit seinem Rand zurück, auch wo der Name ohne ihn stand (wie bei Groß- und Kleinschreibung zählt die Schreibweise der Tabelle).
//
// Schreibweisen (`plainSpelling`): Ein typografischer Apostroph und ein geschützter Bindestrich werden in der SUCHE wie die einfachen Zeichen gelesen, der Schlüssel der Tabelle bleibt, wie er ist. Die genaue Schreibweise
// geht vor. Nur ohne sie gilt der Eintrag der anderen (`spelling`), und `applyPlan` legt den Wortlaut als weiteren Wert in denselben Eintrag, damit der Rückweg zeichengleich ist. Nicht für Mail-Adressen.
//
// Benannte Lücken (Spec 8.4): Ein Dritter mitten im Satz ohne Anrede („die Kollegin Schmidt“) wird nicht gefunden. Wer in `keep` steht, wird nur geschützt, wenn er als eigene Fundstelle auftaucht
// oder als Wort im Text steht; Einträge der Ausnahmeliste und „hier lassen“ sperren nur die Fundstelle, die sie selbst treffen. Eine Fundstelle in einem Wikilink-Ziel (`[[Max Mustermann]]`) bleibt stehen
// (das Ziel ist geschützt), der Anzeigetext nach `|` ist frei.
// Besitzervorschlag aus der Struktur (Spec 8.1 Leitplanke 1): das Paar aus dem Mail-Kopf (`entities`) und der Signaturblock des Absenders. Ein Wert, den die Regel `signature` im Block nach der Grußformel
// (oder hinter `-- `) findet (Telefon, Mail, Adresse, IBAN), bekommt als `suggestedOwner` den Namen, der im selben Block davor steht (keine Leerzeile dazwischen); steht dort kein Name, gibt es keinen
// Vorschlag (Zentrale, `info@`). Das Paar aus dem Kopf geht vor. Es bleibt ein Vorschlag: bestätigt wird im Prüffenster, im unbeaufsichtigten Lauf ändert er nichts (dort werden nur bekannte Werte ersetzt).
// Von Hand markierte Stellen (`Mark`, Prüffenster „weitere Stellen markieren“): jeder Wortlaut wird an allen freien Stellen des Textes ein Kandidat ohne Besitzervorschlag.
// Suchen im Text: eine Schleife über Wortanfänge, kein verschachtelter Quantor; die Erkenner und die Bereiche kommen linear aus dem Kit.

import { ID_DETECTORS } from "./identifiers";
import {
  applyEdits,
  findPlaceholders,
  formatPlaceholder,
  isPlaceholderId,
  wordRunsAfter,
  wordRunsBefore,
  type Edit,
  type PlaceholderCarrier,
  type PlaceholderField,
  type PlaceholderParts,
} from "../../../kit/placeholder";
import {
  normalizeTableValue,
  tableAddEntry,
  tableAddValue,
  tableFindValue,
  tableIsException,
  tableIsPlain,
  tableSetException,
  tableSetPlain,
  type PlaceholderTable,
} from "../../../kit/placeholder-table";
import {
  CONFIDENCE_RANK,
  detectClosing,
  detectEmail,
  detectGreeting,
  detectHeader,
  detectPhone,
  detectPostalAddress,
  detectSalutation,
  detectSignature,
  type Detector,
  type Finding,
  type FindingKind,
} from "../../../kit/pii-detect";
import { listProtectedSpans, listReplaceableSpans, type TextRange } from "../../../kit/replaceable-spans";
import { apart, type GapRefusal } from "../../../kit/placeholder-gap";
import type { StuckPlace, TransformEntity, TransformRequest, TransformResult } from "../../../kit/pseudonymizer-source";
import { startPatternRun, type PatternFound, type PatternSet } from "./patterns";
import type { RuleGroup } from "./settings";

// ---- Typen -------------------------------------------------------------------------------------------------------------------------------------

/** Was der Aufrufer und der Nutzer schon entschieden haben: „hier lassen“ für ein Dokument und die Ausnahmeliste („immer lassen“). */
export interface Decisions { keepHere(documentKey: string, value: string): boolean; isException(value: string): boolean }

export type CandidateKind = "person" | "organisation" | "mail" | "phone" | "address" | "iban" | "number";

/** Eine offene Fundstelle. `partId` ist `""` für einen Wert aus `entities` (er steht in keinem Teil; `entity` nennt den Index). `confidence` ist 0,9 (hoch), 0,6 (mittel) oder 0,3 (niedrig).
 *  `suggestedOwner` ist der Wert, an den die STRUKTUR diese Fundstelle bindet (das Paar aus dem Mail-Kopf: bei einer Adresse der Name, bei einem Namen die Adresse); ohne Strukturbeleg `null`
 *  (Spec 8.1 Leitplanke 1: sonst „gehört niemandem“). */
export type Candidate = { value: string; kind: CandidateKind; partId: string; start: number; end: number; confidence: number; suggestedOwner: string | null; entity?: number; auto?: true };

/** Eine geplante Ersetzung. `placeholder` ist der Text für einen bekannten Wert, `null` für einen offenen (dann hängt `candidate` daran). */
export interface PlannedEdit { partId: string; start: number; end: number; value: string; field: PlaceholderField | null; kind: CandidateKind; placeholder: string | null; candidate: Candidate | null; spelling?: Spelling }

/** Ein bekannter Wert in anderer Schreibweise: `base` steht in der Tabelle und hat `placeholder`; der Wortlaut der Stelle kommt in `applyPlan` in denselben Eintrag. `placeholder` und `candidate` der Stelle sind `null`. */
export interface Spelling { base: string; placeholder: string }

/** Ein Wert aus `entities`: `kept` (bleibt im Klartext), bekannt (`placeholder`) oder offen (`placeholder` `null`, Kandidat in `candidates`). `lead`, `tail`: Zeichen am Rand, die nicht zum Wert gehören und stehen bleiben. */
export interface EntitySlot { value: string; field: PlaceholderField | null; kind: CandidateKind; kept: boolean; placeholder: string | null; lead?: string; tail?: string }
export interface PlannedEntity { name?: EntitySlot; email?: EntitySlot }

/** `replacements`: Wortlaut eines bekannten Werts, wie er im Text stand, zu seinem Platzhalter. `candidates`: Entities zuerst, dann nach Teil und Stelle. */
export type PlanResult = { replacements: Map<string, string>; candidates: Candidate[]; edits: PlannedEdit[]; entities: PlannedEntity[]; incomplete?: true;
  /** Nur mit `idsFirst`: Teile, in denen von einem offenen Fund etwas im Klartext stehen bleibt. Kein Wert. */
  displaced?: string[];
  /** Wo ein Fund an einem Wort klebt und stehen bleibt, weil ein Leerzeichen dort etwas zerbräche (`solidIn`). */
  stuck?: StuckPlace[] };

/** Die Antwort zu einem Kandidaten (eine Karte je Wert, `candidateKey`). `replace`: bei Person oder Organisation neuer Eintrag mit `carrier` (Vorgabe: Person) oder ein weiterer Name für `entry`;
 *  bei Adresse, Telefon, Mail oder IBAN gehört der Wert `owner`: dem vorgeschlagenen Besitzer (`"suggested"`, Vorgabe wenn es einen gibt), niemandem (`"nobody"`, sonst Vorgabe) oder einem Eintrag. */
export type Answer =
  | { action: "replace"; carrier?: PlaceholderCarrier; entry?: string; owner?: "suggested" | "nobody" | { entry: string } }
  | { action: "keep-here" }
  | { action: "keep-always" };

// ---- kleine Helfer -----------------------------------------------------------------------------------------------------------------------------

const FIELD_OF_KIND: Readonly<Record<CandidateKind, PlaceholderField | null>> = { person: null, organisation: null, mail: "mail", phone: "phone", address: "address", iban: "iban", number: "number" };
const KIND_OF_FINDING: Readonly<Record<FindingKind, CandidateKind>> = { person: "person", email: "mail", phone: "phone", iban: "iban", address: "address", number: "number" };

/** Eine Kennnummer im Sinn der Regel „ohne Rückfrage“: IBAN, Steuer-ID, Rentenversicherungsnummer, jeweils mit gültiger Prüfziffer (die Erkenner des Kits melden sie nur dann). Eine von Hand markierte oder per
 *  Muster-Datei gefundene Nummer gehört nicht dazu: diese Fundstellen sind keine Kennnummer-Erkenner. */
const isIdentifier = (f: Finding): boolean => f.kind === "iban" || (f.kind === "number" && (f.rule === "tax-id" || f.rule === "pension-id"));
const CONFIDENCE = { high: 0.9, medium: 0.6, low: 0.3 } as const;
/** Über den Rängen der Erkenner (0 bis 2): eine bekannte Form schlägt einen gleich langen Erkenner, ein Wert der Sperrliste schlägt beide. */
const RANK_KNOWN = 4;
const RANK_KEPT = 5;
const RANK_ENTITY = CONFIDENCE_RANK.high;
const SEPARATOR_PRIORITY = -1;
const MAX_WORDS = 10;
const MAX_FORM_LENGTH = 200;

// Ohne `\p{No}` (Hochzahlen, Brüche): die Nummer einer Fußnote steht direkt hinter ihrem Wort und ist eine Grenze wie ein Satzzeichen. Dieselbe Regel, nach der `findPlaceholders` den Rand liest
// (code-kit `pure/placeholder`, `wordRunsBefore` und `wordRunsAfter`): Was ersetzt wird, findet der Rückweg wieder.
const WORD_CHAR = /[\p{L}\p{Nd}\p{Nl}_]/u;
const ALNUM = /[\p{L}\p{Nd}\p{Nl}]/u;

function codePointBefore(text: string, index: number): string | undefined {
  if (index <= 0) return undefined;
  const low = text.charCodeAt(index - 1);
  if (low >= 0xdc00 && low <= 0xdfff && index >= 2) {
    const high = text.charCodeAt(index - 2);
    if (high >= 0xd800 && high <= 0xdbff) return text.slice(index - 2, index);
  }
  return text.charAt(index - 1);
}
function codePointAt(text: string, index: number): string | undefined {
  if (index >= text.length) return undefined;
  const cp = text.codePointAt(index);
  return cp === undefined ? undefined : String.fromCodePoint(cp);
}
const isWord = (ch: string | undefined): boolean => ch !== undefined && WORD_CHAR.test(ch);
const isAlnum = (ch: string | undefined): boolean => ch !== undefined && ALNUM.test(ch);
const MARK = /\p{M}/u;
/** Variantenwähler und Tastenkappe (`ℹ️`, `1️⃣`) sind Kombinationszeichen, aber Teil eines Symbols: dahinter beginnt ein Wort. */
const SYMBOL_MARK = /[\uFE0E\uFE0F\u20E3]/u;
const isMark = (ch: string | undefined): boolean => ch !== undefined && MARK.test(ch) && !SYMBOL_MARK.test(ch);
/** So weit liest die Wortgrenze über Kombinationszeichen hinweg; längere Folgen gelten als Grenze (die Suche bleibt linear). */
const MAX_SKIP = 32;

/** Das Zeichen vor `index`, das ein Kombinationszeichen trägt: zerlegte Schreibweise (NFD) zählt wie das zusammengesetzte Zeichen, ein Variantenwähler hinter `⚠` bleibt Satzzeichen. */
function baseBefore(text: string, index: number): { ch: string | undefined; at: number } {
  let at = index;
  for (let step = 0; step < MAX_SKIP; step++) {
    const ch = codePointBefore(text, at);
    if (ch === undefined || !isMark(ch)) return { ch, at: at - (ch?.length ?? 0) };
    at -= ch.length;
  }
  return { ch: undefined, at };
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
/** Setzte sich ein Platzhalter für `field`, der bei `index` endet, im Text dahinter fort? `_2` bis `_99` läsen sich als seine Nummer, hinter einem Namen auch ein Feldwort (`Erika Muster_Mail`). `_2026` nicht:
 *  Eine Nummer hat höchstens zwei Ziffern. */
function readsOn(text: string, index: number, field: PlaceholderField | null): boolean {
  if (text.charAt(index) !== "_") return false;
  const rest = text.slice(index, index + 12);
  return /^_(?:[1-9][0-9]|[2-9])(?![0-9])/.test(rest) || (field === null && /^_(?:mail|telefon|adresse|nummer|phone|address|iban|number)/i.test(rest));
}

const isBlank = (ch: string): boolean => ch === " " || ch === "\n" || ch === "\t" || ch === "\r" || ch === " " || ch === "\f" || ch === "\v";

/** Das Gerüst eines Platzhalters oder `null`, wenn der Eintrag den Wert nicht hat (vergessen, Konflikt). */
function formatFound(parts: PlaceholderParts | undefined, lang: "de" | "en"): string | null {
  return parts === undefined ? null : formatPlaceholder(parts, lang);
}

/** Die Entscheidungen, die in der Tabelle stehen. */
export function decisionsOf(table: PlaceholderTable): Decisions {
  return { keepHere: (documentKey, value) => tableIsPlain(table, documentKey, value), isException: (value) => tableIsException(table, value) };
}

/** Die Schlüssel, nach denen zwei Fundstellen „derselbe Wert“ sind und eine Karte teilen: Art und normalisierte Form. */
export function candidateKey(c: { kind: CandidateKind; value: string }): string {
  return `${c.kind === "organisation" ? "person" : c.kind}|${normalizeTableValue(FIELD_OF_KIND[c.kind], c.value)}`;
}

/** Die Kandidaten, je Wert einer (der erste; trägt er keinen Besitzervorschlag, der erste, der einen trägt). In der Reihenfolge des ersten Auftretens. */
export function uniqueCandidates(candidates: readonly Candidate[]): Candidate[] {
  const out = new Map<string, Candidate>();
  for (const c of candidates) {
    const k = candidateKey(c);
    const had = out.get(k);
    if (had === undefined) out.set(k, c);
    else if (had.suggestedOwner === null && c.suggestedOwner !== null) out.set(k, { ...had, suggestedOwner: c.suggestedOwner });
  }
  return [...out.values()];
}

/** Die Fundstellen, die eine Rückfrage brauchen. Mit `autoIds` (Einstellung „Kennnummern ohne Rückfrage ersetzen“) bleibt eine Kennnummer-Fundstelle draußen, wenn jede Fundstelle desselben Werts eine ist; sie
 *  bekommt dann in `applyPlan` die Vorgabe der Engine (ersetzen, Besitzer nur aus der Struktur). Ohne `autoIds` sind es alle. */
export function openCandidates(candidates: readonly Candidate[], autoIds: boolean): Candidate[] {
  if (!autoIds) return [...candidates];
  const open = new Set(candidates.filter((c) => c.auto !== true).map(candidateKey));
  return candidates.filter((c) => open.has(candidateKey(c)));
}

/** Der Plan nur mit den Kennnummern unter den Kandidaten (Lauf „Nur Kennnummern“): alles andere Offene wird nicht ersetzt und nicht gefragt; was die Tabelle schon kennt, wird wie sonst ersetzt. */
export function onlyAutoCandidates(plan: PlanResult): PlanResult {
  return { ...plan, candidates: plan.candidates.filter((c) => c.auto === true) };
}

// ---- Bereiche ----------------------------------------------------------------------------------------------------------------------------------

/** `ranges` ohne die Löcher; beide sortiert und überlappungsfrei. */
function subtract(ranges: readonly TextRange[], holes: readonly TextRange[]): TextRange[] {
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
function inside(ranges: readonly TextRange[], start: number, end: number): boolean {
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

/** Endungen, die im Dateinamen immer Endung sind, auch hinter einer Domain mit Bindestrich (`stemEnd`). */
const FILE_EXTENSIONS: ReadonlySet<string> = new Set(["pdf", "md", "txt", "doc", "docx", "odt", "rtf", "xls", "xlsx", "ods", "csv", "ppt", "pptx", "odp", "png", "jpg", "jpeg", "gif", "webp", "heic", "svg", "tif", "tiff", "bmp", "eml", "msg", "ics", "vcf", "zip", "gz", "7z", "rar", "mp3", "m4a", "wav", "mp4", "mov", "html", "htm", "xml", "json", "pages", "key", "numbers", "epub"]);

/** Wo die Endung eines Dateinamens beginnt (`name.length`, wenn es keine gibt). */
function stemEnd(name: string): number {
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return name.length;
  const ext = name.slice(dot + 1);
  if (ext.length < 1 || ext.length > 5) return name.length;
  for (let i = 0; i < ext.length; i++) if (!/[A-Za-z0-9]/.test(ext.charAt(i))) return name.length;
  // `max@example.org` ohne Endung: der letzte Punkt gehört zur Adresse, wenn hinter dem `@` bis zu ihm kein weiterer Punkt und kein Trenner steht. Mit Bindestrich (`max@example-firma.org`) nur,
  // wenn die Endung keine gängige Dateiendung ist: `Treffen@home-office.pdf` behält seine Endung (Gegenlesung Runde 2).
  const at = name.lastIndexOf("@", dot);
  if (at >= 0) {
    const domain = name.slice(at + 1, dot);
    if (domain !== "" && !/[ ._]/.test(domain) && (!domain.includes("-") || !FILE_EXTENSIONS.has(ext.toLowerCase()))) return name.length;
  }
  return dot;
}

/** Was ein Teil für die Suche ist: der Text, in dem gesucht wird (gleich lang wie das Original), und die Bereiche, in denen ersetzt werden darf. */
export function viewOf(part: { kind: "text" | "line" | "filename"; value: string }): { view: string; ranges: TextRange[] } {
  if (part.kind === "filename") {
    const end = stemEnd(part.value);
    const stem = part.value.slice(0, end);
    const placeholders = findPlaceholders(stem).map((p) => ({ start: p.start, end: p.end }));
    let view = "";
    for (let i = 0; i < stem.length; i++) {
      const ch = stem.charAt(i);
      view += ch === "_" || ch === "-" ? " " : ch;
    }
    return { view, ranges: subtract(end > 0 ? [{ start: 0, end }] : [], placeholders) };
  }
  const placeholders = findPlaceholders(part.value).map((p) => ({ start: p.start, end: p.end }));
  return { view: part.value, ranges: subtract(listReplaceableSpans(part.value, { allow: ["mailto-target"] }), placeholders) };
}

// ---- zusammengesetzte Sicht für die Erkenner -----------------------------------------------------------------------------------------------------

/** Die Erkenner lesen keine zerlegte Schreibweise (`Gu` statt `Günther Müller`): sie bekommen den Text Zeichen für Zeichen zusammengesetzt, ihre Funde werden auf die Stellen im Original zurückgerechnet.
 *  Ein Kombinationszeichen ohne zusammengesetzte Form (`m̈`) entfällt in der Sicht, der Fund deckt es im Original mit ab. Einmal je Teil gebaut. */
function composedView(view: string): (run: Detector) => Finding[] {
  const whole = view.normalize("NFC");
  if (whole === view && ![...view.matchAll(/\p{M}/gu)].some((m) => !SYMBOL_MARK.test(m[0]))) return (run) => run(view);
  let composed = "";
  const starts: number[] = [];
  const ends: number[] = [0];
  for (const m of view.matchAll(/\P{M}\p{M}*|\p{M}+/gu)) {
    const cluster = m[0].normalize("NFC").replace(/\p{M}/gu, (c) => (SYMBOL_MARK.test(c) ? c : ""));
    for (let i = 0; i < cluster.length; i++) { starts.push(m.index); ends.push(m.index + m[0].length); }
    composed += cluster;
  }
  starts.push(view.length);
  // Stellen UND Wortlaut kommen aus dem Original.
  return (run) => run(composed).map((f) => {
    const start = starts[f.start] ?? view.length;
    const end = ends[f.end] ?? view.length;
    return { ...f, start, end, text: view.slice(start, end) };
  });
}

// ---- bekannte Formen im Text suchen --------------------------------------------------------------------------------------------------------------

type Tag = "keep" | "known" | "entity";
const TAG_RANK: Readonly<Record<Tag, number>> = { entity: 0, known: 1, keep: 2 };
type ScanField = null | "address" | "mail";
const SCAN_FIELDS: readonly ScanField[] = [null, "address", "mail"];

/** `leads`, `tails`: Zeichen, mit denen eine Form anfängt oder aufhört, obwohl dort kein Wort beginnt oder endet (`„Zwirner Kestrel“`, `Kestrel!`). */
interface FormSet { map: Map<string, Tag>; /** Bekannte Formen unter ihrer einfachen Schreibweise (`plainSpelling`). */ alike: Set<string>; first: Set<string>; maxWords: number; maxLength: number; leads: Set<string>; tails: Set<string> }

const startsWord = (text: string): boolean => isWord(codePointAt(text, 0));
const endsWord = (text: string): boolean => isAlnum(baseBefore(text, text.length).ch) || text.endsWith(".");

/** Der Wert ohne die Zeichen am Rand, die weder Buchstabe noch Ziffer sind: `„Zwirner Kestrel“` zu `Zwirner Kestrel`. */
function withoutEdges(text: string): { lead: string; core: string; tail: string } {
  let start = 0;
  while (start < text.length && !isAlnum(codePointAt(text, start))) start += codePointAt(text, start)?.length ?? 1;
  let end = text.length;
  while (end > start && !endsWord(text.slice(start, end))) end -= codePointBefore(text, end)?.length ?? 1;
  return { lead: text.slice(0, start), core: text.slice(start, end), tail: text.slice(end) };
}

const MAIL_CORE = /^[^\s<>()[\]"',;:]+@[^\s<>()[\]"',;:@]+$/;
/** Klammern und Anführungszeichen im Inneren: `Zwirner Kestrel (Vertrieb` ist kein Name. */
const ENCLOSING = /[()[\]{}<>"„“”‚‘«»‹›]/;
/** Zeichen, die paarweise etwas einfassen und auch im Namen vorkommen: steht eines nur an einem Rand und im Inneren (`'Zwirner' Kestrel`), gehört es zum Wert. */
const PAIRED = ["'", "’", "`", "*", "_", "~"];

/** Trägt der Wert Zeichen am Rand und ist er ohne sie sicher ein Name (mindestens zwei Wörter) oder eine Adresse, dann seine Teile, sonst `null`. Ein einzelnes Wort (`(Team)`, `Max!`) gilt nur, wie es
 *  dasteht: ohne den Rand ersetzte es ein alltägliches Wort im ganzen Text. Fasst ein Randzeichen nur einen Teil ein (`"Zwirner" Kestrel`), gehört es zum Wert. */
function trimmedName(field: ScanField, text: string): { lead: string; core: string; tail: string } | null {
  const parts = withoutEdges(text);
  const { lead, core, tail } = parts;
  if (core === "" || (lead.trim() === "" && tail.trim() === "")) return null;
  if (field === "mail") return MAIL_CORE.test(core) ? parts : null;
  if (ENCLOSING.test(core) || PAIRED.some((ch) => core.includes(ch) && lead.includes(ch) !== tail.includes(ch))) return null;
  const words = core.split(/\s+/u).filter((w) => /\p{L}/u.test(w));
  return words.length >= 2 && words.some((w) => /\p{L}{3}/u.test(w.normalize("NFC"))) ? parts : null;
}

const formKey = (field: ScanField, key: string): string => `${field ?? ""}|${key}`;
/** Die Schreibweise, unter der die Suche typografische Apostrophe und geschützte Bindestriche mit den einfachen gleichsetzt; Zeichen für Zeichen, gleich lang. */
const plainSpelling = (text: string): string => text.replace(/[\u2019\u02bc]/g, "'").replace(/[\u2010\u2011]/g, "-");
/** Wie viele Zeichen vom Anfang des ersten Wortes die Vorauswahl vergleicht. */
const PREFIX = 3;
/** Höchstens so viele Enden je Anfang werden geprüft (die Suche bleibt linear, auch bei Text aus lauter Wortgrenzen). */
const MAX_ENDS = 24;

function addForm(set: FormSet, field: ScanField, text: string, tag: Tag): void {
  const key = normalizeTableValue(field, text);
  if (key === "" || key.length > MAX_FORM_LENGTH) return;
  const k = formKey(field, key);
  const had = set.map.get(k);
  if (had !== undefined && TAG_RANK[had] >= TAG_RANK[tag]) return;
  set.map.set(k, tag);
  if (tag === "known" && field !== "mail") set.alike.add(formKey(field, plainSpelling(key)));
  const words = key.split(" ");
  // Ein Randzeichen allein (`- Zwirner Kestrel`) wählt nichts aus: dort zählt der Anfang des Namens mit.
  set.first.add(plainSpelling(startsWord(key) ? (words[0] ?? "") : key).slice(0, PREFIX));
  set.maxWords = Math.min(MAX_WORDS, Math.max(set.maxWords, words.length));
  set.maxLength = Math.max(set.maxLength, key.length);
  if (!startsWord(key)) set.leads.add(codePointAt(key, 0) ?? "");
  if (!endsWord(key)) set.tails.add(codePointBefore(key, key.length) ?? "");
}

/** Nach dem Wort liest ein Bindestrich oder ein Adresszeichen weiter: dort endet ein ganzes Wort nicht. */
export function boundaryOk(view: string, start: number, end: number, field: ScanField, emphasis?: Emphasis): boolean {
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

interface ScanHit { start: number; end: number; field: ScanField; tag: Tag; text: string }

/** Wie viele Code-Einheiten die Vorauswahl faltet: genug für `PREFIX` Zeichen auch in zerlegter Schreibweise. */
const PREFIX_WINDOW = 16;

/** Ob ein Wortanfang an `i` eine bekannte Form eröffnen könnte: die ersten Zeichen (eins bis drei) des GEFALTETEN Ausschnitts stehen unter den Anfängen der Formen (NFD und `ß` zählen wie in der Tabelle). */
function mayStart(view: string, i: number, set: FormSet): boolean {
  const head = plainSpelling(normalizeTableValue(null, view.slice(i, i + PREFIX_WINDOW)));
  for (let k = 1; k <= PREFIX && k <= head.length; k++) {
    if (set.first.has(head.slice(0, k))) return true;
  }
  return false;
}

/** `filename`: die Sicht eines Dateinamens, in der `_` und `-` Leerzeichen sind; dort darf eine Mail-Form Leerzeichen tragen (ihre Dateinamenform, `max muster@example.org`). */
function scanForms(view: string, set: FormSet, filename = false, emphasis?: Emphasis): ScanHit[] {
  const out: ScanHit[] = [];
  const n = view.length;
  if (set.map.size === 0) return out;
  const window = Math.min(MAX_FORM_LENGTH, set.maxLength * 3 + 16); // zerlegte Schreibweise ist bis zu dreimal so lang
  let i = 0;
  while (i < n) {
    const ch = codePointAt(view, i) ?? " ";
    // Von einer Unterstrich-Folge zählt nur der erste als Wortanfang; jeder weitere läse die Folge davor noch einmal.
    const atStart = (isWord(ch) || set.leads.has(ch)) && !(ch === "_" && view.charAt(i - 1) === "_") && !wordBefore(view, i, emphasis);
    if (atStart && mayStart(view, i, set)) {
      let gaps = 0;
      let tested = 0;
      for (let j = i + 1; j <= n && j - i <= window && tested < MAX_ENDS && gaps < set.maxWords; j++) {
        const prev = view.charAt(j - 1);
        const cur = j < n ? view.charAt(j) : "";
        if (cur !== "" && isBlank(cur) && !isBlank(prev)) gaps++;
        const low = cur.charCodeAt(0);
        if (cur !== "" && low >= 0xdc00 && low <= 0xdfff) continue; // mitten in einem Zeichenpaar
        const wordEnd = (isAlnum(baseBefore(view, j).ch) || prev === "." || set.tails.has(codePointBefore(view, j) ?? "")) && (cur === "" || !wordAfter(view, j, emphasis));
        if (!wordEnd) continue;
        tested++;
        const sub = view.slice(i, j);
        for (const field of SCAN_FIELDS) {
          if (field === "mail" && !filename && sub.includes(" ")) continue;
          const key = normalizeTableValue(field, sub);
          const tag = set.map.get(formKey(field, key)) ?? (field !== "mail" && set.alike.has(formKey(field, plainSpelling(key))) ? "known" : undefined);
          if (tag !== undefined && boundaryOk(view, i, j, field, emphasis)) out.push({ start: i, end: j, field, tag, text: sub });
        }
      }
    }
    i += ch.length;
  }
  return out;
}

// ---- Planen ------------------------------------------------------------------------------------------------------------------------------------

const DETECTORS: readonly { group: RuleGroup; run: Detector }[] = [
  { group: "patterns", run: detectEmail },
  { group: "patterns", run: ID_DETECTORS.iban },
  { group: "patterns", run: ID_DETECTORS.taxId },
  { group: "patterns", run: ID_DETECTORS.pensionId },
  { group: "patterns", run: detectPhone },
  { group: "header-lines", run: detectHeader },
  { group: "salutation", run: detectGreeting },
  { group: "salutation", run: detectSalutation },
  { group: "salutation", run: detectClosing },
  { group: "signature", run: detectSignature },
  { group: "postal-address", run: detectPostalAddress },
];

/** Alle Erkennergruppen aus: die Planung findet dann nur noch, was die Tabelle schon kennt. */
const NO_RULES: Record<RuleGroup, boolean> = { patterns: false, salutation: false, signature: false, "header-lines": false, "postal-address": false };

type KeepFn = (field: PlaceholderField | null, text: string) => boolean;

/** Wer in `keep` steht, in der Ausnahmeliste oder für dieses Dokument „hier lassen“: in der Form des jeweiligen Feldes verglichen. */
function keepMatcher(keep: readonly string[], decisions: Decisions, documentKey: string): KeepFn {
  const fields: (PlaceholderField | null)[] = [null, "mail", "phone", "address", "iban", "number"];
  const set = new Set<string>();
  for (const k of keep) for (const f of fields) {
    const core = f === null || f === "mail" ? trimmedName(f, k)?.core : undefined;
    for (const text of core === undefined ? [k] : [k, core]) { const key = normalizeTableValue(f, text); if (key !== "") set.add(`${f ?? ""}|${key}`); }
  }
  return (field, text) => set.has(`${field ?? ""}|${normalizeTableValue(field, text)}`) || decisions.isException(text) || decisions.keepHere(documentKey, text);
}

/** Steht zwischen zwei Stellen eine Leerzeile? (Ein Signaturblock endet an ihr.) */
function hasBlankLine(between: string): boolean {
  let afterBreak = false;
  for (let i = 0; i < between.length; i++) {
    const ch = between.charAt(i);
    if (ch === "\n") { if (afterBreak) return true; afterBreak = true; }
    else if (ch !== " " && ch !== "\t" && ch !== "\r") afterBreak = false;
  }
  return false;
}

/** Strukturbeleg „Signaturblock“ (Spec 8.1 Leitplanke 1, 8.5): Ein Wert, den die Regel `signature` im Block nach der Grußformel (oder hinter `-- `) findet, wird der Person vorgeschlagen, deren Name
 *  in diesem Block steht: der nächste Name davor, ohne Leerzeile dazwischen (der Block endet an ihr). Steht kein Name im Block (Zentrale, `info@`), gibt es keinen Vorschlag. Nur ein Vorschlag:
 *  die Bestätigung bleibt im Prüffenster; im unbeaufsichtigten Lauf ändert er nichts, weil dort nur bekannte Werte ersetzt werden. */
function signatureOwner(view: string, f: Finding, names: readonly Finding[]): string | null {
  if (f.rule !== "signature" || f.kind === "person") return null;
  let best: Finding | null = null;
  for (const n of names) if (n.end <= f.start && (best === null || n.end > best.end)) best = n;
  return best !== null && !hasBlankLine(view.slice(best.end, f.start)) ? best.text : null;
}

interface Hit { start: number; end: number; text: string; field: PlaceholderField | null; kind: CandidateKind; rank: number; kept: boolean; placeholder: string | null; confidence: number; owner: string | null; auto: boolean; spelling?: Spelling }

const kindOfField = (f: PlaceholderField | null): CandidateKind => (f === null ? "person" : f);

/** Ein Zeichen, das im Dateinamen noch zum lokalen Teil einer Adresse gelesen wird: Buchstaben (auch Umlaute, auch zerlegt mit Zeichen `\p{M}`), Ziffern, `'`, `_` und die Zeichen `.%+-` des Kit-Musters. */
const LOCAL_CHAR = /^[\p{L}\p{M}\p{N}'’_.%+-]$/u;
/** Ein Zeichen des Wortes direkt vor dem `@` (ohne Trenner): es gehört immer zur Adresse, auch wenn dort eine bekannte Form steht (`max` in `hans-max@example.org`). */
const SEGMENT_CHAR = /^[\p{L}\p{M}\p{N}'’]$/u;
/** Am Anfang des gierigen Werts nicht mitgenommen: ein Trenner bleibt im Dateinamen stehen. */
const LOCAL_LEAD = /^['’._%+-]$/;

/** Wie viele Stellen in `[0, i)` von mindestens einer Spanne bedeckt sind (Präfixsumme, linear über Differenzen); `c[e] - c[s] > 0` heißt: in `[s, e)` liegt eine bedeckte Stelle. */
function coverage(n: number, spans: readonly TextRange[]): Int32Array {
  const diff = new Int32Array(n + 1);
  for (const s of spans) {
    const a = Math.max(0, Math.min(s.start, n));
    const b = Math.max(0, Math.min(s.end, n));
    if (b <= a) continue;
    diff[a] = (diff[a] ?? 0) + 1;
    diff[b] = (diff[b] ?? 0) - 1;
  }
  const c = new Int32Array(n + 1);
  let run = 0;
  for (let i = 0; i < n; i++) {
    run += diff[i] ?? 0;
    c[i + 1] = (c[i] ?? 0) + (run > 0 ? 1 : 0);
  }
  return c;
}
const covered = (c: Int32Array, s: number, e: number): boolean => (c[e] ?? 0) - (c[s] ?? 0) > 0;

/** Ob in `[s, e)` nur Zeichen eines lokalen Teils stehen (kein Leerzeichen, keine Klammer, kein Komma). */
function onlyLocal(text: string, s: number, e: number): boolean {
  for (const ch of text.slice(s, e)) if (!LOCAL_CHAR.test(ch)) return false;
  return true;
}

/** Je Stelle Anfang und Ende der Spanne mit dem frühesten Anfang, die sie bedeckt, sonst -1. Linear nach dem Sortieren: eine Stelle bekommt die erste Spanne (nach Anfang), die sie erreicht. */
function earliestSpan(n: number, spans: readonly TextRange[]): { start: Int32Array; end: Int32Array } {
  const start = new Int32Array(n).fill(-1);
  const end = new Int32Array(n).fill(-1);
  let filled = 0;
  for (const s of [...spans].sort((a, b) => a.start - b.start)) {
    const a = Math.max(0, s.start);
    const b = Math.min(n, s.end);
    for (let i = Math.max(a, filled); i < b; i++) { start[i] = a; end[i] = b; }
    filled = Math.max(filled, b);
  }
  return { start, end };
}

/**
 * `filename`: die Adressen, gierig gelesen (Entscheidung Johannes 2026-11-25). Ausgangspunkt ist jedes `@` eines Mail-Funds, aus dem Kit-Muster auf dem rohen Stamm (dort sind `-` und `_` Zeichen des
 * lokalen Teils, `[A-Z0-9._%+-]`, und eine Domain mit Bindestrich wird gelesen) oder aus der Sicht (eine zweite Adresse direkt hinter einer ersten). Vom `@` läuft der Anfang nach links: erst über das
 * Wort direkt davor (immer Teil der Adresse), dann über Buchstaben, Ziffern und `'_.%+-`, bis zu einem Leerzeichen, einem anderen Zeichen, dem Rand des ersetzbaren Bereichs (ein Platzhalter wird nie
 * mitgenommen), dem Ende des vorigen Funds oder einer Stelle, die ein Treffer der Formenliste oder ein anderer Fund der Sicht trägt (`stops`: ein Name oder eine Nummer davor bleibt ein eigener Treffer und wird nie Teil eines
 * Mail-Werts, sonst überlebte er das Vergessen im Wert einer anderen Zeile). Ein Trenner am Anfang bleibt stehen.
 * Ausnahme (Welle 38, Restfall 1): Reicht eine erkannte Telefonnummer über einen Trenner in das Wort direkt vor dem `@` (`030-1234567@example.com`), ist sie ein Stück des lokalen Teils;
 * der Wert beginnt dann am Anfang der Nummer, sonst bliebe die Vorwahl als Klartext stehen. Nur wenn zwischen ihrem Anfang und dem `@` ausschließlich Zeichen eines lokalen Teils stehen (kein Leerzeichen,
 * keine Klammer), die Nummer gegen die Mail-Stelle ohne Sprung ohnehin verlöre (sonst bleibt sie eigener Treffer, `0171-2345678@a.de`), kein anderer Treffer in diesem Stück liegt (eine Anschrift, deren Hausnummer der Erkenner zur Nummer liest) und dieser Anfang nicht vor dem Rand oder dem vorigen Fund liegt; sonst bleibt es
 * beim Wort vor dem `@`. Namen, IBAN und Anschriften ziehen den Anfang nie (Gegenlesung Welle 38). Liest der Erkenner eine Ziffergruppe davor zur Nummer (Jahr, Tag eines Datums, Postleitzahl), geht sie mit
 * in den Mail-Wert: zu viel ersetzen ist der ungefährliche Fehler.
 * Vorrang: Berührt die gierige Fassung einen Treffer der Formenliste mit Feld `mail` (bekannt, Mail-Kopf, `keep`) oder einen Mail-Fund der Sicht, der bekannt oder bewahrt ist (`held`: Tabelle,
 * Ausnahmeliste, „hier lassen“, `keep`), entfällt sie, und es gilt, was ohne sie gälte. Zurück kommen nur Fassungen, die kein Fund der Sicht schon trägt; der längere gewinnt dann in `applyEdits`.
 * Linear: jedes Zeichen wird je `@` höchstens einmal gelesen und nie über das Ende des vorigen Funds hinaus, die Prüfungen sind Präfixsummen.
 */
const DOMAIN_AHEAD = /^@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}/u;
function greedyMails(name: string, ranges: readonly TextRange[], stops: readonly (ScanHit | Finding)[], viewMails: readonly Finding[], held: (text: string) => boolean): { start: number; end: number; text: string }[] {
  const stem = name.slice(0, stemEnd(name));
  const n = stem.length;
  const free = viewMails.filter((v) => v.end <= n && inside(ranges, v.start, v.end));
  const formCov = coverage(n, stops);
  // Nur Telefonnummern dürfen den Anfang über das Wort vor dem `@` hinaus ziehen (Restfall 1); ein Name, eine IBAN oder eine Anschrift davor bleibt ein eigener Treffer (Gegenlesung Welle 38).
  const isPhone = (h: ScanHit | Finding): boolean => "kind" in h && h.kind === "phone";
  const phoneSpan = earliestSpan(n, stops.filter(isPhone));
  // Ein anderer Treffer im übersprungenen Stück (eine Anschrift, deren Hausnummer der Telefon-Erkenner mitliest) verbietet den Sprung (Gegenlesung Runde 2).
  const otherCov = coverage(n, stops.filter((h) => !isPhone(h)));
  const heldCov = coverage(n, [...stops.filter((h) => "field" in h && h.field === "mail"), ...free.filter((v) => held(v.text))]);
  const shown = new Set(free.map((v) => `${String(v.start)}:${String(v.end)}`));
  // Je `@` das weiteste Ende (das rohe Muster liest eine Domain mit Bindestrich, die Sicht nicht).
  const ends = new Map<number, number>();
  // Je `@` einer Adresse, die für sich gefunden ist (Sicht, bekannte Form, Mail-Kopf, `keep`), ihr Anfang.
  const starts = new Map<number, number>();
  for (const f of [...free, ...stops.filter((h) => "field" in h && h.field === "mail")]) {
    const at = stem.indexOf("@", f.start);
    if (at < 0 || at >= f.end) continue;
    starts.set(at, Math.min(starts.get(at) ?? f.start, f.start));
    ends.set(at, Math.max(ends.get(at) ?? 0, f.end));
  }
  for (const f of detectEmail(stem)) {
    const ats: number[] = [];
    for (let at = stem.indexOf("@", f.start); at >= 0 && at < f.end; at = stem.indexOf("@", at + 1)) ats.push(at);
    // Adressen, zwischen denen nur `-` oder `_` steht, liest das Muster als EINEN Fund. Von rechts: Eine für sich gefundene Adresse bleibt für sich (die letzte bis zum Ende des Funds). Eine andere
    // (Domain mit Bindestrich) reicht bis vor die nächste, die für sich gefunden ist, sonst bis zum Ende des Funds.
    let until = f.end;
    // `info_kasse@example.org-neu.person@…`: Das Muster liest den Anfang der nächsten Adresse als Ende dieser Domain. Ist die nächste für sich gefunden, reicht diese hier nur bis davor.
    for (const [at, start] of starts) if (at >= f.end && start > (ats.at(-1) ?? 0)) until = Math.min(until, start);
    while (until < f.end && /[-_.]/.test(stem.charAt(until - 1))) until--;
    for (const at of ats.reverse()) {
      if (!ends.has(at) || at === ats[0]) ends.set(at, Math.max(ends.get(at) ?? 0, until));
      const start = starts.get(at);
      if (start === undefined) continue;
      until = start;
      while (until > f.start && /[-_]/.test(stem.charAt(until - 1))) until--;
    }
  }
  const out: { start: number; end: number; text: string }[] = [];
  let floor = 0;
  let ri = 0;
  let last: TextRange | null = null;
  // `max@example.orgDE8937…`: Der Fund liest den Anfang der IBAN als Ende der Domain, und die längere IBAN nähme ihm die Stelle. Dann endet die Adresse davor.
  const ibans = stops.filter((h) => "kind" in h && h.kind === "iban");
  const foundStarts = [...starts.values()].sort((x, y) => x - y);
  const cutAt = (at: number, end: number, limit: number): number => {
    const h = ibans.find((x) => x.start > at && x.start < end && x.end > end);
    if (h !== undefined && /\.\p{L}{2,}$/u.test(stem.slice(at, h.start))) return h.start;
    // `info@example.org.jörg@example.org`: Der Fund liest den Namen der nächsten Adresse als Ende dieser Domain. Hinter ihm steht dann noch deren Domain, sie gehört dazu,
    // aber nichts von einer Adresse, die für sich gefunden ist.
    const stop = Math.min(limit, foundStarts.find((x) => x >= end) ?? n);
    let to = end;
    for (let next = DOMAIN_AHEAD.exec(stem.slice(to, stop)); next !== null; next = DOMAIN_AHEAD.exec(stem.slice(to, stop))) to += next[0].length;
    return to;
  };
  for (const at of [...ends.keys()].sort((x, y) => x - y)) {
    while (ri < ranges.length && (ranges[ri]?.end ?? 0) <= at) ri++;
    const range = ranges[ri];
    const end = cutAt(at, ends.get(at) ?? at, range?.end ?? n);
    const low = Math.max(floor, range?.start ?? 0);
    floor = Math.max(floor, end);
    if (range === undefined || range.start > at || end > range.end) continue;
    let start = at;
    let segment = true;
    while (start > low) {
      const ch = codePointBefore(stem, start);
      if (ch === undefined) break;
      if (segment && SEGMENT_CHAR.test(ch)) { start -= ch.length; continue; }
      if (segment) {
        segment = false;
        const reach = start < at ? (phoneSpan.start[start] ?? -1) : -1;
        // Nur wenn die Nummer gegen die Mail-Stelle ohne Sprung ohnehin verlöre (die längere gewinnt): sonst nähme der Sprung einer Nummer, die bisher ersetzt wurde, ihren Treffer (Gegenlesung Runde 3, `0171-2345678@a.de`).
        const phoneLength = (phoneSpan.end[start] ?? -1) - reach;
        if (reach >= low && reach < start && end - start > phoneLength && onlyLocal(stem, reach, start) && !covered(otherCov, reach, start)) { start = reach; break; }
      }
      if (!LOCAL_CHAR.test(ch) || covered(formCov, start - ch.length, start)) break;
      start -= ch.length;
    }
    while (start < at && LOCAL_LEAD.test(stem.charAt(start))) start++;
    // `info@example.org.jörg@example.org`: Der vorige Fund reicht schon über dieses `@` oder bis davor. Dann gehört auch der Rest dieser Adresse zu ihm, sonst bliebe ihre Domain stehen.
    if (low >= at && last !== null && last.end >= at && last.end < end && last.start >= range.start) start = last.start;
    if (start >= at || covered(heldCov, start, end)) continue;
    last = { start, end };
    const key = `${String(start)}:${String(end)}`;
    if (shown.has(key)) continue;
    shown.add(key);
    out.push({ start, end, text: stem.slice(start, end) });
  }
  return out;
}

/** Was die eigenen Muster gefunden haben, je gelesenem Text (vorab im Worker gelesen, `planWithPatterns`). */
export interface PatternReads { fileError: boolean; of: (text: string) => PatternFound }

/** Die Texte, die die Muster je Teil lesen. Ein Dateiname wird dreimal gelesen (roh, nur `_` als Leerzeichen, `_` und `-` als Leerzeichen). */
function patternTexts(part: TransformRequest["parts"][number], view: string): Set<string> {
  return new Set(part.kind === "filename" ? [part.value, part.value.replace(/_/g, " "), view] : [view]);
}

/** `planTransform` mit den Mustern der Muster-Datei: erst alle Texte im Worker lesen (ein gemeinsames Zeitbudget), dann planen. */
export async function planWithPatterns(req: TransformRequest, table: PlaceholderTable, decisions: Decisions, enabled: Record<RuleGroup, boolean>, lang: "de" | "en" = "de", patterns: PatternSet | null = null, idsFirst = false): Promise<PlanResult> {
  if (patterns === null) return planTransform(req, table, decisions, enabled, lang, null, idsFirst);
  const run = startPatternRun(patterns);
  const found = new Map<string, PatternFound>();
  for (const part of req.parts) {
    if (part.value === "") continue;
    const { view, ranges } = viewOf(part);
    if (ranges.length === 0) continue;
    for (const text of patternTexts(part, view)) if (!found.has(text)) found.set(text, await run(text));
  }
  return planTransform(req, table, decisions, enabled, lang, { fileError: patterns.fileError !== null, of: (text) => found.get(text) ?? { hits: [], complete: false } }, idsFirst);
}

/**
 * Was in der Anfrage steht und was die Tabelle dazu sagt. Ändert nichts. `enabled` schaltet die Regelgruppen der Erkenner ab: ein abgeschalteter Erkenner meldet keinen Kandidaten, ersetzt aber, was die
 * Tabelle schon kennt (ein bekannter Wert verschwindet nicht, weil eine Gruppe aus ist). `lang` ist die Sprache der Platzhalter-Wörter (Spec 8.1).
 * `patterns` sind die Fundstellen der eigenen Muster der Muster-Datei; ihre Fundstellen gehen in dieselbe Auflösung wie die der Erkenner. `incomplete`: mindestens ein Teil ist damit nicht ganz geprüft.
 */
export function planTransform(req: TransformRequest, table: PlaceholderTable, decisions: Decisions, enabled: Record<RuleGroup, boolean>, lang: "de" | "en" = "de", patterns: PatternReads | null = null, idsFirst = false): PlanResult {
  const keep = keepMatcher(req.keep ?? [], decisions, req.documentKey);
  const lookup = (field: PlaceholderField | null, text: string): string | null => formatFound(tableFindValue(table, field, text), lang);
  // Steht ein Wert mit Randzeichen in der Tabelle (`„Zwirner Kestrel“`), gilt der Name ohne sie als derselbe Wert, außer er steht selbst darin.
  const trimmedOriginal = new Map<string, string>();
  const formOf = (field: PlaceholderField | null, text: string): string => `${field ?? ""}|${normalizeTableValue(field, text)}`;
  const original = (field: PlaceholderField | null, text: string): string => (lookup(field, text) !== null ? text : (trimmedOriginal.get(formOf(field, text)) ?? text));

  // Die Formen, nach denen im Text gesucht wird. Sie werden gesammelt und am Ende gebaut: für Dateinamen gibt es eine eigene Liste (N4).
  const adds: { field: ScanField; text: string; tag: Tag }[] = [];
  for (const v of table.values) {
    if (v.field !== null && v.field !== "address" && v.field !== "mail") continue;
    if (lookup(v.field, v.text) === null) continue;
    adds.push({ field: v.field, text: v.text, tag: "known" });
    // Eine Hochzahl am Rand eines Werts der Tabelle gehört zu ihm: ohne sie käme beim Einblenden mehr zurück, als dastand.
    const parts = v.field === "address" ? null : trimmedName(v.field, v.text);
    const core = parts === null || /\p{No}/u.test(parts.lead + parts.tail) ? undefined : parts.core;
    if (core === undefined || lookup(v.field, core) !== null || trimmedOriginal.has(formOf(v.field, core))) continue;
    trimmedOriginal.set(formOf(v.field, core), v.text);
    adds.push({ field: v.field, text: core, tag: "known" });
  }
  // Je einfacher Schreibweise der erste bekannte Wert der Tabelle: für Stellen, deren genaue Schreibweise sie nicht kennt.
  const alike = new Map<string, string>();
  const alikeKey = (field: PlaceholderField | null, text: string): string => `${field ?? ""}|${plainSpelling(normalizeTableValue(field, text))}`;
  const addAlike = (field: ScanField, text: string, base: string): void => {
    if (field !== "mail" && !alike.has(alikeKey(field, text))) alike.set(alikeKey(field, text), base);
  };
  for (const a of adds) addAlike(a.field, a.text, original(a.field, a.text));
  for (const k of req.keep ?? []) for (const f of SCAN_FIELDS) adds.push({ field: f, text: k, tag: "keep" });
  // Im Dateinamen trennen `_` und `-` wie ein Leerzeichen (`viewOf`): ein `keep`-Wert mit Bindestrich (`max-muster@example.org`) wäre dort nie zu finden, und sein hinterer Teil würde Kandidat (K2b).
  // Darum steht er zusätzlich in seiner Dateinamenform als Sperre, aber nur in der Formenliste der Dateinamen-Teile: in Text und Zeilen sperrte `Max Muster` sonst einen bekannten Wert, der nicht in `keep` steht (N4).
  const filenameAdds: { field: ScanField; text: string; tag: Tag }[] = [];
  const hasFilename = req.parts.some((p) => p.kind === "filename");
  if (hasFilename) {
    for (const k of req.keep ?? []) {
      const asName = k.replace(/[_-]/g, " ");
      if (asName !== k) for (const f of SCAN_FIELDS) filenameAdds.push({ field: f, text: asName, tag: "keep" });
    }
  }
  // Dasselbe für bekannte Werte und Werte aus dem Mail-Kopf (Welle 37, Stichprobe zur Task „Adressen mit Bindestrich im Dateinamen“): `Hans-Peter Muster` und `max-muster@example.org`
  // stünden im Dateinamen sonst als Klartext, ohne Kandidat. Ihre Dateinamenform steht nur in der Formenliste der Dateinamen-Teile, und ein Treffer wird auf den Wert der Tabelle
  // zurückgeführt (`filenameOriginal`), damit er seinen Platzhalter findet.
  const filenameOriginal = new Map<string, string>();
  const filenameKey = (field: PlaceholderField | null, text: string): string => `${field ?? ""}|${normalizeTableValue(field, text)}`;
  const addFilenameForm = (a: { field: ScanField; text: string; tag: Tag }): void => {
    if (!hasFilename || a.tag === "keep") return;
    const asName = plainSpelling(a.text).replace(/[_-]/g, " ");
    if (asName === a.text) return;
    filenameAdds.push({ field: a.field, text: asName, tag: a.tag });
    filenameOriginal.set(filenameKey(a.field, asName), a.text);
    if (a.tag === "known") addAlike(a.field, asName, original(a.field, a.text));
  };

  // Die Werte aus dem Mail-Kopf: Teil der Suche (auch wo kein Erkenner anschlägt) und, wenn unbekannt, offene Kandidaten.
  const entities: PlannedEntity[] = [];
  const partner = new Map<string, string>();
  const slotOf = (value: string | undefined, field: PlaceholderField | null): EntitySlot | undefined => {
    if (value === undefined || value.trim() === "") return undefined;
    const slot = { field, kind: kindOfField(field) };
    const trimmed = trimmedName(field === "mail" ? "mail" : null, value);
    if (keep(field, value) || (trimmed !== null && keep(field, trimmed.core))) return { ...slot, value, kept: true, placeholder: null };
    // Kennt die Tabelle den Wert nicht, wie er dasteht, zählt der Name ohne seine Randzeichen: Sie bleiben im Text, und eine Person bekommt nicht je Schreibung einen Eintrag.
    const known = original(field, value);
    if (trimmed === null || lookup(field, known) !== null) return { ...slot, value: known, kept: false, placeholder: lookup(field, known) };
    const core = original(field, trimmed.core);
    return { ...slot, value: core, kept: false, placeholder: lookup(field, core), lead: trimmed.lead, tail: trimmed.tail };
  };
  (req.entities ?? []).forEach((e: TransformEntity) => {
    const name = slotOf(e.name, null);
    const email = slotOf(e.email, "mail");
    entities.push({ ...(name ? { name } : {}), ...(email ? { email } : {}) });
    if (name && !name.kept && name.placeholder === null) adds.push({ field: null, text: name.value, tag: "entity" });
    if (email && !email.kept && email.placeholder === null) adds.push({ field: "mail", text: email.value, tag: "entity" });
    if (name && email && !name.kept && !email.kept) {
      partner.set(`|${normalizeTableValue(null, name.value)}`, email.value);
      partner.set(`mail|${normalizeTableValue("mail", email.value)}`, name.value);
    }
  });
  const partnerOf = (field: PlaceholderField | null, text: string): string | null => partner.get(`${field ?? ""}|${normalizeTableValue(field, text)}`) ?? null;
  const buildForms = (list: readonly { field: ScanField; text: string; tag: Tag }[]): FormSet => {
    const set: FormSet = { map: new Map(), alike: new Set(), first: new Set(), maxWords: 1, maxLength: 0, leads: new Set(), tails: new Set() };
    for (const a of list) addForm(set, a.field, a.text, a.tag);
    return set;
  };
  for (const a of adds) addFilenameForm(a);
  // Ein unbekannter Wert aus dem Mail-Kopf wird als er selbst gefragt, nicht als Schreibweise eines anderen.
  const asked = new Set(adds.filter((a) => a.tag === "entity").map((a) => alikeKey(a.field, a.text) + "|" + normalizeTableValue(a.field, a.text)));
  const forms = buildForms(adds);
  const filenameForms = filenameAdds.length > 0 ? buildForms([...adds, ...filenameAdds]) : forms;

  const edits: PlannedEdit[] = [];
  const candidates: Candidate[] = [];
  const replacements = new Map<string, string>();

  entities.forEach((e, index) => {
    for (const slot of [e.name, e.email]) {
      if (slot === undefined || slot.kept || slot.placeholder !== null) continue;
      candidates.push({ value: slot.value, kind: slot.kind, partId: "", start: 0, end: slot.value.length, confidence: CONFIDENCE.high, suggestedOwner: partnerOf(slot.field, slot.value), entity: index });
    }
  });

  let incomplete = patterns !== null && patterns.fileError;

  const displaced: string[] = [];
  const stuck = new Set<StuckPlace>();
  for (const part of req.parts) {
    if (part.value === "") continue;
    const { view, ranges } = viewOf(part);
    if (ranges.length === 0) continue;
    const hits: Hit[] = [];
    const blocked: (TextRange & { place: StuckPlace | null })[] = [];
    const emphasis = emphasisOf(part.kind, part.value);
    const solid = solidOf(req, part);
    const detect = composedView(view);
    const push = (start: number, end: number, field: PlaceholderField | null, kind: CandidateKind, rank: number, confidence: number, tag: Tag | null, owner: string | null = null, raw?: string, auto = false): void => {
      // Unterstriche: ein Paar, das der Fund am Rand mitliest (`_max@…`), bleibt außen.
      const lead = emphasis.byStart.get(start);
      if (lead !== undefined && lead.end < end) start = lead.end;
      const tail = emphasis.byEnd.get(end);
      if (tail !== undefined && tail.start > start) end = tail.start;
      if (end <= start || !inside(ranges, start, end)) return;
      // `raw` gilt nur für Dateinamen; sonst zählt die (ggf. gekürzte) Stelle.
      const seen = part.kind === "filename" ? (raw ?? view.slice(start, end)) : view.slice(start, end);
      const text = original(field, part.kind === "filename" ? (filenameOriginal.get(filenameKey(field, seen)) ?? seen) : seen);
      const placeholder = lookup(field, text);
      // Ohne `acceptSpaced` klebt der Platzhalter an seinem Nachbarn. Läse er sich mit dem Rest als ein anderer, setzte der Rückweg einen fremden Wert ein: Dann bleibt die Stelle im Ganzen, wie sie ist.
      const merges = part.kind !== "filename" && req.acceptSpaced !== true && readsOn(view, end, field);
      const base = placeholder === null && !asked.has(alikeKey(field, text) + "|" + normalizeTableValue(field, text)) ? alike.get(alikeKey(field, text)) : undefined;
      const baseHolder = base === undefined ? null : lookup(field, base);
      const spelling = base === undefined || baseHolder === null ? undefined : { base, placeholder: baseHolder };
      const kept = merges || tag === "keep" || keep(field, text) || (text !== seen && keep(field, seen)) || (spelling !== undefined && keep(field, spelling.base));
      // Läuft neben dem Fund hinter Unterstrichen ein Wort weiter (`Konto_DE89…`), fände der Rückweg den Platzhalter nicht, und ein Leerzeichen änderte die Bedeutung. In den eigenen Notizen (`acceptStuck` und
      // `acceptSpaced`) erfährt es die Person: Dort wird nicht ersetzt, und der Teil gilt als nicht ganz geprüft. Bei jedem anderen fragte danach niemand, und der Eintrag käme nie an: Dort wird ersetzt wie neben
      // einem Buchstaben (`apart`).
      if (req.acceptStuck === true && req.acceptSpaced === true && part.kind !== "filename" && ((view.charAt(start - 1) === "_" && wordBefore(view, start, emphasis)) || (view.charAt(end) === "_" && wordAfter(view, end, emphasis)))) {
        // Im Lauf „Nur Kennnummern“ halten nur Kennnummern die Notiz an.
        if (!kept && (!idsFirst || auto)) blocked.push({ start, end, place: solid({ start, end }, true, true) });
        return;
      }
      hits.push({ start, end, text, field, kind, rank: kept ? RANK_KEPT : placeholder !== null || spelling !== undefined ? RANK_KNOWN : rank, kept, placeholder: kept ? null : placeholder, confidence, owner, auto, ...(spelling && !kept ? { spelling } : {}) });
    };
    const formHits = part.kind === "filename" ? scanForms(view, filenameForms, true) : scanForms(view, forms, false, emphasis);
    for (const h of formHits) {
      const field = h.field;
      push(h.start, h.end, field, kindOfField(field), RANK_ENTITY, CONFIDENCE.high, h.tag);
    }
    const found = DETECTORS.map((d) => ({ group: d.group, findings: detect(d.run) }));
    if (part.kind === "filename") {
      const all = found.flatMap((g) => g.findings);
      const viewMails = all.filter((f) => f.kind === "email");
      const stops = [...formHits, ...all.filter((f) => f.kind !== "email")];
      for (const g of greedyMails(part.value, ranges, stops, viewMails, (t) => keep("mail", t) || lookup("mail", t) !== null)) {
        if (!enabled.patterns && lookup("mail", g.text) === null && !keep("mail", g.text)) continue;
        push(g.start, g.end, "mail", "mail", CONFIDENCE_RANK.high, CONFIDENCE.high, null, null, g.text);
      }
    }
    // Die Namen, die ein Signaturblock tragen kann: die Namenszeile nach der Grußformel und die erste Zeile hinter `-- `.
    const blockNames = found.flatMap((g) => g.findings).filter((f) => f.kind === "person" && (f.rule === "closing" || f.rule === "signature") && !keep(null, f.text));
    // Derselbe Wert wird oft von zwei Regeln gefunden (die Mail-Adresse als Muster und als Signatur); der Besitzervorschlag hängt an der Stelle, nicht an der Regel, die gewinnt.
    const owners = new Map<string, string>();
    for (const g of found) for (const f of g.findings) {
      const owner = signatureOwner(view, f, blockNames);
      if (owner !== null) owners.set(`${String(f.start)}:${String(f.end)}`, owner);
    }
    for (const g of found) {
      for (const f of g.findings) {
        const kind = KIND_OF_FINDING[f.kind];
        const field = FIELD_OF_KIND[kind];
        // Eine abgeschaltete Gruppe meldet nichts Neues, aber ein bekannter Wert wird weiter ersetzt.
        if (!enabled[g.group] && lookup(field, f.text) === null && !keep(field, f.text)) continue;
        push(f.start, f.end, field, kind, CONFIDENCE_RANK[f.confidence], CONFIDENCE[f.confidence], null, owners.get(`${String(f.start)}:${String(f.end)}`) ?? null, undefined, isIdentifier(f));
      }
    }
    // Eigene Muster; der Wert ist immer der Wortlaut des Originals.
    if (patterns !== null) {
      for (const text of patternTexts(part, view)) {
        const found2 = patterns.of(text);
        if (!found2.complete) incomplete = true;
        for (const h of found2.hits) push(h.start, h.end, FIELD_OF_KIND[h.kind], h.kind, CONFIDENCE_RANK.high, CONFIDENCE.high, null, null, part.value.slice(h.start, h.end));
      }
    }
    // Überlappung: der längere gewinnt, bei Gleichstand der Rang; `applyEdits` ist die Quelle der Regel.
    // `idsFirst` (Lauf „Nur Kennnummern“): eine Kennnummer gewinnt auch gegen einen längeren offenen Fund, sonst bliebe sie unter ihm stehen (`Tel +49 <Steuer-ID>`). Bekanntes und Bewahrtes behält den Vorrang.
    const isSettled = (h: Hit): boolean => h.auto || h.kept || h.placeholder !== null || h.spelling !== undefined;
    const pool = idsFirst ? hits.filter((h) => isSettled(h) || !hits.some((a) => a.auto && a.start < h.end && h.start < a.end)) : hits;
    const resolved = applyEdits(view, pool.map((h, i): Edit => ({ start: h.start, end: h.end, insert: String(i), priority: h.rank }))).applied;
    // `idsFirst`: ein offener Fund, von dem außerhalb dessen, was ersetzt oder bewahrt wird, etwas stehen bleibt (von der Kennnummer verdrängt oder direkt daneben). Die Restprüfung sieht ihn neben dem neuen
    // Platzhalter nicht immer (`Hallo Erika <Steuer-ID>`), deshalb wird er hier gemeldet, auf dem Text vor der Ersetzung.
    if (idsFirst) {
      const settled = resolved.map((r) => pool[Number(r.insert)]).filter((h): h is Hit => h !== undefined && isSettled(h));
      const bare = (i: number): boolean => isAlnum(view.charAt(i)) && !settled.some((h) => h.start <= i && i < h.end);
      if (hits.some((h) => !isSettled(h) && Array.from({ length: h.end - h.start }, (_, i) => h.start + i).some(bare))) displaced.push(part.id);
    }
    // Gemeldet wird nur, was auch kein anderer Fund abdeckt (ersetzt, offen oder bewahrt).
    const settledSpans = resolved.map((r) => pool[Number(r.insert)]).filter((h): h is Hit => h !== undefined);
    for (const b of blocked) {
      if (settledSpans.some((h) => h.start <= b.start && b.end <= h.end)) continue;
      // Wo auch ein Leerzeichen nichts nützte, hält die Stelle nicht die ganze Notiz an: Sie wird einzeln gemeldet.
      if (b.place === null) incomplete = true;
      else stuck.add(b.place);
    }
    for (const r of resolved) {
      const h = pool[Number(r.insert)];
      if (h === undefined || h.kept) continue;
      if (h.spelling !== undefined) {
        edits.push({ partId: part.id, start: h.start, end: h.end, value: h.text, field: h.field, kind: h.kind, placeholder: null, candidate: null, spelling: h.spelling });
      } else if (h.placeholder !== null) {
        replacements.set(h.text, h.placeholder);
        edits.push({ partId: part.id, start: h.start, end: h.end, value: h.text, field: h.field, kind: h.kind, placeholder: h.placeholder, candidate: null });
      } else {
        const candidate: Candidate = { value: h.text, kind: h.kind, partId: part.id, start: h.start, end: h.end, confidence: h.confidence, suggestedOwner: partnerOf(h.field, h.text) ?? h.owner, ...(h.auto ? { auto: true as const } : {}) };
        candidates.push(candidate);
        edits.push({ partId: part.id, start: h.start, end: h.end, value: h.text, field: h.field, kind: h.kind, placeholder: null, candidate });
      }
    }
  }
  return { replacements, candidates, edits, entities, ...(incomplete ? { incomplete: true as const } : {}), ...(displaced.length > 0 ? { displaced } : {}), ...(stuck.size > 0 ? { stuck: [...stuck] } : {}) };
}

// ---- Von Hand markierte Stellen ------------------------------------------------------------------------------------------------------------------

/** Eine Stelle, die der Nutzer im Prüffenster von Hand markiert hat („Text ansehen und weitere Stellen markieren“, Spec 8.5): der Wortlaut und die Art. Jede Fundstelle dieses Wortlauts im Text wird ein Kandidat. */
export type Mark = { value: string; kind: CandidateKind };

/** Jede Stelle eines Teils, an der der Wortlaut als ganzes Wort in einem ersetzbaren Bereich steht (nicht in Code, Link-Zielen, URLs, Tags). In Dateinamen gilt `_`/`-` als Leerzeichen wie beim Erkennen;
 *  `needle` (der Wert des Fundes) bleibt der Wortlaut der Markierung, sonst fände `KD-123456` im Dateinamen den Eintrag der Tabelle nicht (dort als `KD 123456` gesucht) und die Notiz bliebe für immer zurückgehalten. */
function markPlaces(part: TransformRequest["parts"][number], { value, kind }: Mark): { needle: string; start: number; end: number }[] {
  if (part.value === "") return [];
  const { view, ranges } = viewOf(part);
  const needle = part.kind === "filename" ? value.replace(/[_-]/g, " ") : value;
  if (needle.trim() === "") return [];
  const out: { needle: string; start: number; end: number }[] = [];
  const emphasis = emphasisOf(part.kind, part.value);
  const first = codePointAt(needle, 0);
  const last = baseBefore(needle, needle.length).ch;
  let from = 0;
  for (;;) {
    const at = view.indexOf(needle, from);
    if (at < 0) return out;
    from = at + needle.length;
    const end = at + needle.length;
    if (isWord(first) && wordBefore(view, at, emphasis)) continue;
    if (isWord(last) && wordAfter(view, end, emphasis)) continue;
    // Bei Namen ist `_` im Dateinamen nur ein Leerzeichen; Nummern, IBAN, Adressen behalten ihre Trennzeichen.
    if (inside(ranges, at, end)) out.push({ needle: kind === "person" || kind === "organisation" ? value.replace(/_/g, " ") : value, start: at, end });
  }
}

/** Die Kandidaten und Ersetzungen zu den Markierungen: jede Stelle (`markPlaces`), die keine berührt, die der Plan schon belegt (bekannt oder offen). Längere Wortlaute zuerst, sonst nähme ein
 *  kurzer (`4711`) dem längeren (`QX 4711 0815`) die Stelle weg. Die Sicherheit ist 1, weil der Mensch es gesagt hat; einen Besitzervorschlag gibt es nicht (Spec 8.1 Leitplanke 1). */
function placeMarks(req: TransformRequest, plan: PlanResult, marks: readonly Mark[]): { candidates: Candidate[]; edits: PlannedEdit[] } {
  const candidates: Candidate[] = [];
  const edits: PlannedEdit[] = [];
  const taken = new Map<string, TextRange[]>();
  for (const e of plan.edits) {
    const list = taken.get(e.partId) ?? [];
    list.push({ start: e.start, end: e.end });
    taken.set(e.partId, list);
  }
  const seen = new Set<string>();
  for (const mark of [...marks].sort((a, b) => b.value.length - a.value.length)) {
    const key = candidateKey(mark);
    if (seen.has(key) || mark.value.trim() === "") continue;
    seen.add(key);
    for (const part of req.parts) {
      const occupied = taken.get(part.id) ?? [];
      for (const { needle, start, end } of markPlaces(part, mark)) {
        if (occupied.some((o) => start < o.end && o.start < end)) continue;
        const candidate: Candidate = { value: needle, kind: mark.kind, partId: part.id, start, end, confidence: 1, suggestedOwner: null };
        candidates.push(candidate);
        edits.push({ partId: part.id, start, end, value: needle, field: FIELD_OF_KIND[mark.kind], kind: mark.kind, placeholder: null, candidate });
        occupied.push({ start, end });
      }
      taken.set(part.id, occupied);
    }
  }
  return { candidates, edits };
}

/** Ob an einer Stelle eines markierten Werts Buchstaben oder Ziffern stehen blieben, die der Plan (mit den Markierungen) nicht ersetzt: die Stelle überschneidet eine belegte nur teilweise. */
export function marksLeftUncovered(req: TransformRequest, plan: PlanResult, marks: readonly Mark[]): boolean {
  return req.parts.some((part) => {
    const edits = plan.edits.filter((e) => e.partId === part.id);
    const { view } = viewOf(part);
    return marks.some((mark) => markPlaces(part, mark).some(({ start, end }) => {
      let at = start;
      for (const e of [...edits].sort((a, b) => a.start - b.start)) {
        if (e.end <= at || e.start >= end) continue;
        if (ALNUM.test(view.slice(at, Math.max(at, e.start)))) return true;
        at = e.end;
      }
      return ALNUM.test(view.slice(at, Math.max(at, end)));
    }));
  });
}

/** Die Kandidaten zu den Markierungen (für die Karten des Prüffensters). Leer, wenn der Wortlaut nirgends als freies Wort steht. */
export function markCandidates(req: TransformRequest, plan: PlanResult, marks: readonly Mark[]): Candidate[] {
  return placeMarks(req, plan, marks).candidates;
}

/** Der Plan mit den markierten Stellen als weiteren Kandidaten und Ersetzungen. */
export function withMarks(req: TransformRequest, plan: PlanResult, marks: readonly Mark[]): PlanResult {
  if (marks.length === 0) return plan;
  const added = placeMarks(req, plan, marks);
  return { ...plan, candidates: [...plan.candidates, ...added.candidates], edits: [...plan.edits, ...added.edits] };
}

/** Wie `withMarks`, für Markierungen, die schon entschieden sind (Import): was „hier“ oder „immer lassen“ heißt, bleibt stehen, was die Tabelle kennt, wird ohne Rückfrage ersetzt. */
export function withHumanMarks(req: TransformRequest, plan: PlanResult, marks: readonly Mark[], table: PlaceholderTable, decisions: Decisions, lang: "de" | "en" = "de"): PlanResult {
  const added = placeMarks(req, plan, marks.filter((m) => !decisions.isException(m.value) && !decisions.keepHere(req.documentKey, m.value)));
  const replacements = new Map(plan.replacements);
  const candidates = [...plan.candidates];
  const edits = [...plan.edits];
  for (const edit of added.edits) {
    const known = formatFound(tableFindValue(table, edit.field, edit.value), lang);
    if (known === null) { edits.push(edit); if (edit.candidate !== null) candidates.push(edit.candidate); continue; }
    replacements.set(edit.value, known);
    edits.push({ ...edit, placeholder: known, candidate: null });
  }
  return { ...plan, replacements, candidates, edits };
}

// ---- Ausführen ---------------------------------------------------------------------------------------------------------------------------------

export type Outcome = {
  /** Die Tabelle mit den neuen Einträgen, Ausnahmen und Entscheidungen; die Eingabe, wenn nichts dazukam. */
  table: PlaceholderTable;
  changed: boolean;
  parts: { id: string; value: string }[];
  entities: TransformEntity[];
  applied: number;
} & Pick<TransformResult, "spaced" | "stuck" | "remaining">;
export type Applied = ({ ok: true } & Outcome) | { ok: false };

/** Die Vorgabe zu einem Kandidaten, wenn niemand etwas anderes sagt: ersetzen, Besitzer nur aus der Struktur (Spec 8.1 Leitplanke 1). Ein Name, dessen Adresse die Tabelle schon einer Person oder
 *  Organisation zuordnet, wird eine weitere Schreibweise dieser Person. */
export function defaultAnswer(c: Candidate, table: PlaceholderTable): Answer {
  if ((c.kind === "person" || c.kind === "organisation") && c.suggestedOwner !== null) {
    const holder = tableFindValue(table, "mail", c.suggestedOwner);
    if (holder !== undefined && holder.carrier !== null) return { action: "replace", entry: holder.id };
  }
  return { action: "replace", owner: c.suggestedOwner !== null ? "suggested" : "nobody" };
}

/** Der Plan für EINE vom Nutzer gewählte Stelle (Befehl „Auswahl pseudonymisieren“, Aufgabe 15): ein Teil `sel` mit dem Wert, ein Kandidat über den ganzen Wert, keine Erkennung. Mit `applyPlan` und einer
 *  Antwort unter `key` entstehen so dieselben Einträge wie im Prüffenster (neue Person, weiterer Name für einen Eintrag, Besitzer eines Werts, vorhandener Wert behält seinen Platzhalter). */
export function planSelection(value: string, kind: CandidateKind): { req: TransformRequest; plan: PlanResult; key: string } {
  const candidate: Candidate = { value, kind, partId: "sel", start: 0, end: value.length, confidence: CONFIDENCE.high, suggestedOwner: null };
  const edit: PlannedEdit = { partId: "sel", start: 0, end: value.length, value, field: FIELD_OF_KIND[kind], kind, placeholder: null, candidate };
  return {
    req: { caller: "pseudonymizer", documentKey: "selection", interactive: true, parts: [{ id: "sel", kind: "line", value }] },
    plan: { replacements: new Map(), candidates: [candidate], edits: [edit], entities: [] },
    key: candidateKey(candidate),
  };
}

/** Gelten die bekannten Stellen des Plans (Werte, die ohne Rückfrage ersetzt werden) auf `table` noch mit demselben Platzhalter? Der Plan entsteht vor dem Prüffenster; kommt währenddessen eine Vergessen-Marke an
 *  (Sync, Minutentakt), wäre der Name der vergessenen Person sonst durch ihren vergessenen Platzhalter ersetzt, statt als neue Person angeboten zu werden (Sicherheits-Lesung Runde 1, K3). */
export function knownStillHold(plan: PlanResult, table: PlaceholderTable, lang: "de" | "en" = "de"): boolean {
  const holds = (field: PlaceholderField | null, value: string, placeholder: string): boolean => {
    const now = tableFindValue(table, field, value);
    return now !== undefined && formatPlaceholder(now, lang) === placeholder;
  };
  for (const e of plan.edits) if (e.placeholder !== null && !holds(e.field, e.value, e.placeholder)) return false;
  for (const e of plan.edits) if (e.spelling !== undefined && !holds(e.field, e.spelling.base, e.spelling.placeholder)) return false;
  for (const ent of plan.entities) for (const slot of [ent.name, ent.email]) if (slot !== undefined && !slot.kept && slot.placeholder !== null && !holds(slot.field, slot.value, slot.placeholder)) return false;
  return true;
}

/** Die Auszeichnungs-Paare neben `edits` werden zu `*`: `findPlaceholders` liest `_` als Wortzeichen, `_Person_…_` fände der Rückweg nicht. `*` zeichnet in Markdown gleich aus. */
function emphasisEdits(emphasis: Emphasis, edits: readonly Edit[]): Edit[] {
  const hit = new Map<number, UnderscoreRun>();
  for (const e of edits) {
    for (const run of [emphasis.byEnd.get(e.start), emphasis.byStart.get(e.end)]) {
      const other = run === undefined ? undefined : emphasis.byStart.get(run.partner);
      if (run !== undefined && other !== undefined) hit.set(run.start, run).set(other.start, other);
    }
  }
  return [...hit.values()].map((r) => ({ start: r.start, end: r.end, insert: "*".repeat(r.end - r.start), priority: SEPARATOR_PRIORITY }));
}

const FOOTNOTE = /\[\^[^[\]\s]+\]/g;

/** Was ein Leerzeichen neben einer Stelle zerbräche (`null`: nichts). */
type Solid = GapRefusal<StuckPlace>;

/** Das Ziel eines Mail-Links, eine Fußnotenmarke, eine Eigenschaft ohne Leerzeichen, eine Mail-Adresse, die auf der klebenden Seite weitergeht. Andere Link-Ziele, Tags und Code
 *  sind geschützt, dort wird gar nichts ersetzt. Gelesen wird der Text erst, wenn eine Stelle danach fragt. */
export function solidIn(text: string, properties: readonly TextRange[] = []): Solid {
  let read: { links: TextRange[]; notes: TextRange[]; mails: TextRange[] } | null = null;
  return ({ start, end }, lead, tail) => {
    read ??= {
      links: listProtectedSpans(text).filter((s) => s.kind === "mailto-target"),
      notes: [...text.matchAll(FOOTNOTE)].map((m) => ({ start: m.index, end: m.index + m[0].length })),
      mails: detectEmail(text),
    };
    if (inside(properties, start, end)) return "property";
    if (inside(read.links, start, end)) return "link";
    if (inside(read.notes, start, end)) return "footnote";
    // Nur die klebende Seite zählt: In `_max@example.org_` liest das Muster den Unterstrich als Teil der Adresse, er zeichnet sie aber nur aus.
    return (lead && inside(read.mails, start - 1, end)) || (tail && inside(read.mails, start, end + 1)) ? "address" : null;
  };
}
// ---- Was von den mitgegebenen Werten noch dasteht ----------------------------------------------------------------------------------------------

/** Ein Wert, wie ihn der Rückblick sucht: wie er dasteht, ohne Randzeichen und ohne Zusatz in Klammern (`Zwirner Kestrel (Vertrieb)`). */
function shapesOf(value: string): string[] {
  const plain = withoutEdges(value.replace(/\([^()]*\)|\[[^[\]]*\]/g, " ")).core;
  return [...new Set([value, withoutEdges(value).core, plain].map((v) => normalizeTableValue(null, v)))].filter((v) => /[\p{L}\p{N}]/u.test(v));
}

/** Hinter einem Namen: der Genitiv (`Kestrels`, `Kestrel’s`), kein längeres Wort (`Mustermann` hinter `Muster`). */
const GENITIVE = /^['’]?s?(?![\p{L}\p{M}])/u;

/** Steht `needle` als ganzes Wort in `text` (beide in der Form der Tabelle)? `mail`: `x.max@example.org` ist eine andere Adresse als `max@example.org`. Ein Name aus mehreren Wörtern zählt auch im Genitiv und in
 *  einer Zusammensetzung (`Zwirner Kestrel-Team`): Er steht dort ganz da, und ein Fehlalarm schadet weniger. Ein einzelnes Wort nicht, sonst hielte `Kestrel-Weg` jeden Text an. */
function standsIn(text: string, needle: string, mail: boolean): boolean {
  for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + needle.length)) {
    const end = at + needle.length;
    const before = codePointBefore(text, at);
    const after = codePointAt(text, end);
    if (!mail && needle.includes(" ")) {
      if (!(startsWord(needle) && /\p{L}/u.test(before ?? "")) && (!endsWord(needle) || GENITIVE.test(text.slice(end, end + 4)))) return true;
      continue;
    }
    const lead = startsWord(needle) && (isAlnum(before) || (before === "-" && isAlnum(codePointBefore(text, at - 1))) || (mail && before !== undefined && ".%+_-".includes(before)));
    const tail = isAlnum(codePointBefore(needle, needle.length)) && (isAlnum(after) || ((after === "-" || (mail && after === ".")) && isAlnum(codePointAt(text, end + 1))));
    if (!lead && !tail) return true;
  }
  return false;
}

/** Welche mitgegebenen Werte nach dem Ersetzen noch in einem Teil stehen, auch dort, wo nie ersetzt wird (Code, Link-Ziele, Tags). Was bleiben soll (`keep`, Ausnahmeliste, „hier lassen“), zählt nicht. */
function remainingEntities(req: TransformRequest, plan: PlanResult, parts: readonly { id: string; value: string }[], decisions: Decisions): { id: string; entity: number }[] {
  const kinds = new Map(req.parts.map((p) => [p.id, p.kind]));
  const texts = parts.map(({ id, value }) => {
    const open = findPlaceholders(value).reduceRight((t, p) => `${t.slice(0, p.start)}\uFFFC${t.slice(p.end)}`, value);
    const filename = kinds.get(id) === "filename";
    return { id, filename, text: normalizeTableValue(null, filename ? open.replace(/[_-]/g, " ") : open) };
  });
  const left = (value: string): boolean => decisions.isException(value) || decisions.keepHere(req.documentKey, value);
  const out: { id: string; entity: number }[] = [];
  const wanted = (req.entities ?? []).map((e, i) => ([[e.name, plan.entities[i]?.name, false], [e.email, plan.entities[i]?.email, true]] as const).flatMap(([value, slot, mail]) =>
    (value === undefined || slot === undefined || slot.kept || left(value) || left(slot.value) ? [] : shapesOf(value).map((shape) => ({ shape, mail })))));
  for (const { id, filename, text } of texts) {
    wanted.forEach((shapes, entity) => {
      if (shapes.some(({ shape, mail }) => standsIn(text, filename ? shape.replace(/[_-]/g, " ") : shape, mail))) out.push({ id, entity });
    });
  }
  return out;
}

/** Ohne `acceptStuck` liest der Aufrufer `stuck` nicht und hielte das Ergebnis für ganz ersetzt: Dann bleibt nichts stehen. */
const solidOf = (req: TransformRequest, part: TransformRequest["parts"][number]): Solid =>
  (part.kind === "filename" || req.acceptStuck !== true ? () => null : solidIn(part.value, part.noSpace === true ? [{ start: 0, end: part.value.length }] : []));

/** Setzt die Antworten um: legt in einer Kopie von `base` die neuen Einträge an (die Kennungen kommen aus `newId`) und baut die Texte. Ein Wert, den `base` inzwischen kennt (ein anderer Weg hat ihn
 *  angelegt), bekommt dessen Platzhalter, keinen zweiten Eintrag. `{ ok: false }`, wenn die Tabelle einen Schritt ablehnt (etwa 99 Werte im Feld, ein vergessener Besitzer): dann ist nichts geändert. */
export function applyPlan(req: TransformRequest, plan: PlanResult, base: PlaceholderTable, answers: ReadonlyMap<string, Answer>, newId: () => string, lang: "de" | "en" = "de"): Applied {
  let table = base;
  let changed = false;
  const fresh = (taken: (id: string) => boolean): string | null => {
    for (let i = 0; i < 32; i++) {
      const id = newId();
      if (isPlaceholderId(id) && !taken(id)) return id;
    }
    return null;
  };
  const resolved = new Map<string, string>(); // candidateKey -> Platzhalter
  const nameOwner = new Map<string, string>(); // normalisierter Name -> Eintrag
  const unique = uniqueCandidates(plan.candidates);
  const ordered = [...unique.filter((c) => c.kind === "person" || c.kind === "organisation"), ...unique.filter((c) => c.kind !== "person" && c.kind !== "organisation")];
  const idTaken = (id: string): boolean => table.entries.some((e) => e.id === id) || table.binds.some((b) => b[0] === id || b[1] === id) || table.decisions.some((d) => d.sid === id);

  for (const c of ordered) {
    const key = candidateKey(c);
    const answer = answers.get(key) ?? defaultAnswer(c, table);
    const field = FIELD_OF_KIND[c.kind];
    if (answer.action === "keep-always") {
      const r = tableSetException(table, c.value, true);
      if (!r.ok) return { ok: false };
      if (r.table !== table) { table = r.table; changed = true; }
      continue;
    }
    if (answer.action === "keep-here") {
      const id = fresh(idTaken);
      if (id === null) return { ok: false };
      const r = tableSetPlain(table, req.documentKey, c.value, true, { id });
      if (!r.ok) return { ok: false };
      if (r.table !== table) { table = r.table; changed = true; }
      continue;
    }
    const existing = tableFindValue(table, field, c.value);
    if (existing !== undefined) {
      const text = formatPlaceholder(existing, lang);
      if (text === null) return { ok: false };
      resolved.set(key, text);
      if (field === null) nameOwner.set(normalizeTableValue(null, c.value), existing.id);
      continue;
    }
    let owner: string | null = null;
    if (field === null) {
      if (answer.entry !== undefined) owner = answer.entry;
      else {
        const id = fresh(idTaken);
        if (id === null) return { ok: false };
        const carrier: PlaceholderCarrier = answer.carrier ?? (c.kind === "organisation" ? "organisation" : "person");
        const e = tableAddEntry(table, id, carrier);
        if (!e.ok) return { ok: false };
        table = e.table;
        owner = id;
      }
      nameOwner.set(normalizeTableValue(null, c.value), owner);
    } else {
      const wish = answer.owner ?? (c.suggestedOwner !== null ? "suggested" : "nobody");
      if (wish === "suggested") {
        if (c.suggestedOwner !== null) owner = nameOwner.get(normalizeTableValue(null, c.suggestedOwner)) ?? tableFindValue(table, null, c.suggestedOwner)?.id ?? null;
      } else if (wish !== "nobody") owner = wish.entry;
      if (owner === null) {
        const id = fresh(idTaken);
        if (id === null) return { ok: false };
        const e = tableAddEntry(table, id, null);
        if (!e.ok) return { ok: false };
        table = e.table;
        owner = id;
      }
    }
    const added = tableAddValue(table, { id: owner, field, text: c.value });
    if (!added.ok) return { ok: false };
    table = added.table;
    changed = true;
    const text = formatPlaceholder(added.placeholder, lang);
    if (text === null) return { ok: false };
    resolved.set(key, text);
  }

  // Eine Karte je Wert (Spec 8.5, N6): Der Wert steht jetzt in der Tabelle. Alle Teile werden noch einmal gegen die nun bekannten Formen geplant (ohne Erkenner: nur Bekanntes zählt), und jede Stelle, die der Plan nicht
  // schon belegt, wird mit ersetzt. Sonst bliebe derselbe Wert dort als Klartext stehen, wo kein Erkenner ihn fand (`Hallo Erika Musterfrau,` am Zeilenanfang wird gefunden, derselbe Gruß mitten in der Zeile nicht).
  // Stellen mit „hier lassen“ und „immer lassen“ bleiben, weil diese Entscheidungen schon in `table` stehen und die Planung sie wie `keep` behandelt.
  let planned = plan.edits;
  if (changed || resolved.size > 0) {
    const taken = new Map<string, TextRange[]>();
    for (const e of plan.edits) taken.set(e.partId, [...(taken.get(e.partId) ?? []), { start: e.start, end: e.end }]);
    const extra = planTransform(req, table, decisionsOf(table), NO_RULES, lang).edits
      .filter((e) => (e.placeholder !== null || e.spelling !== undefined) && !(taken.get(e.partId) ?? []).some((t) => e.start < t.end && t.start < e.end));
    planned = [...plan.edits, ...extra];
  }

  // Andere Schreibweisen bekannter Werte: der Wortlaut wird ein weiterer Wert desselben Eintrags, der Rückweg liest genau ihn.
  const spelled = new Map<PlannedEdit, string>();
  for (const e of planned) {
    if (e.spelling === undefined) continue;
    let found: PlaceholderParts | undefined = tableFindValue(table, e.field, e.value);
    if (found === undefined) {
      const holder = tableFindValue(table, e.field, e.spelling.base);
      const added = holder === undefined ? null : tableAddValue(table, { id: holder.id, field: e.field, text: e.value });
      if (added === null || !added.ok) return { ok: false };
      table = added.table;
      changed = true;
      found = added.placeholder;
    }
    const text = formatFound(found, lang);
    if (text === null) return { ok: false };
    spelled.set(e, text);
  }

  // Die Texte: bekannte Stellen mit ihrem Platzhalter, offene mit dem Ergebnis ihrer Antwort (keine Antwort „ersetzen“: die Stelle bleibt).
  const byPart = new Map<string, Edit[]>();
  for (const e of planned) {
    const text = e.placeholder ?? spelled.get(e) ?? (e.candidate === null ? null : (resolved.get(candidateKey(e.candidate)) ?? null));
    if (text === null) continue;
    const list = byPart.get(e.partId) ?? [];
    list.push({ start: e.start, end: e.end, insert: text, priority: 0 });
    byPart.set(e.partId, list);
  }
  let applied = 0;
  const spaced: { id: string; placeholder: string }[] = [];
  const stuck = new Set(plan.stuck);
  const parts = req.parts.map((p) => {
    const emphasis = emphasisOf(p.kind, p.value);
    // Ohne `acceptSpaced` kommt kein Zeichen dazu, und keins wird ein anderes: Der Text eines Aufrufers, der nichts davon weiß, geht vielleicht zu seiner Quelle zurück.
    const exact = req.acceptSpaced !== true;
    const gap = exact ? "" : p.kind === "filename" ? "-" : " ";
    // Im Dateinamen wird ein Unterstrich daneben gleich zum Bindestrich und trennt dann selbst.
    const around = p.kind === "filename" ? p.value.replace(/_/g, "-") : p.value;
    const placed = apart(around, byPart.get(p.id) ?? [], gap, solidOf(req, p), (e) => p.kind !== "filename" && !exact && (emphasis.byEnd.has(e.start) || emphasis.byStart.has(e.end)));
    const { edits } = placed;
    for (const s of placed.stuck) stuck.add(s.place);
    for (const e of placed.spaced) spaced.push({ id: p.id, placeholder: e.insert });
    if (p.kind === "filename") for (const e of [...edits]) {
      if (p.value.charAt(e.start - 1) === "_") edits.push({ start: e.start - 1, end: e.start, insert: "-", priority: SEPARATOR_PRIORITY });
      if (p.value.charAt(e.end) === "_") edits.push({ start: e.end, end: e.end + 1, insert: "-", priority: SEPARATOR_PRIORITY });
    }
    else if (!exact) edits.push(...emphasisEdits(emphasis, edits));
    const r = applyEdits(p.value, edits);
    applied += r.applied.filter((e) => e.priority !== SEPARATOR_PRIORITY).length;
    return { id: p.id, value: r.text };
  });

  const entityValue = (slot: EntitySlot | undefined): string | undefined => {
    if (slot === undefined) return undefined;
    if (slot.kept) return slot.value;
    const text = slot.placeholder ?? resolved.get(candidateKey({ kind: slot.kind, value: slot.value }));
    return `${slot.lead ?? ""}${text ?? slot.value}${slot.tail ?? ""}`;
  };
  const entities = plan.entities.map((e): TransformEntity => {
    const name = entityValue(e.name);
    const email = entityValue(e.email);
    return { ...(name !== undefined ? { name } : {}), ...(email !== undefined ? { email } : {}) };
  });
  const remaining = req.entities === undefined ? undefined : remainingEntities(req, plan, parts, decisionsOf(table));
  return { ok: true, table, changed, parts, entities, applied, ...(remaining ? { remaining } : {}), ...(spaced.length > 0 ? { spaced } : {}), ...(stuck.size > 0 ? { stuck: [...stuck] } : {}) };
}
