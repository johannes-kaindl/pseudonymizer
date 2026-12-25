// vendored from obsidian-kit@0.171.0, src/pure/note-parts.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Eine Notiz in die Teile für `transform` zerlegen und das Ergebnis zu EINEM neuen Gesamttext zusammensetzen (Bauplan Aufgabe 15; Spec 8.9 „Diese Notiz pseudonymisieren“).
// Rein: kein `obsidian`-Import, kein Schreiben. Das Schreiben (ein `swapNote`) macht der Aufrufer (App `pseudonymizer`: `obsidian/note-actions.ts`).
//
// Zerlegung: der Text hinter dem Frontmatter-Block ist ein Teil (`kind: "text"`, Id `text`); jede Text-Eigenschaft ist ein Teil (`kind: "line"`), eine Liste ein Teil je Eintrag.
// Gelesen wird mit dem Kit-Leser `parseFrontmatter` (flache Skalare und einfache Listen); verschachtelte Werte, Blockskalare, Fortsetzungszeilen und Kommentare im Wert liest er nur teilweise, `patchFrontmatter`
// beim Schreiben aber ganz (es ersetzte den ganzen Wert und löschte die ungelesenen Zeilen: Sicherheits-Lesung Runde 1, B1). Darum gilt je Eigenschaft: der gelesene Wert muss der ganze Wert sein, belegt durch
// Gleichheit mit dem Wert, den Obsidians `parseYaml` für denselben Block liefert (Skalar oder flache Textliste; alles andere, auch ein Block, den `parseYaml` nicht liest, heißt „nicht flach“). Der Block ist genau der des Texts, der
// gelesen und gepatcht wird, nicht der `metadataCache`, der dem Editor um Sekunden nachläuft (Runde 2, N3). Eine solche
// Eigenschaft wird ausgelassen (nicht an `transform` gesendet, nicht gepatcht) und in `skipped` gemeldet (nur der Name, nie der Wert). Nicht gesendet werden Werte, die ein YAML-Leser nicht als Text liest (Datum, Uhrzeit, Wahrheitswert, `null`) und leere Werte.
//
// Zusammensetzen: nur Eigenschaften, deren Wert sich geändert hat, gehen durch `patchFrontmatter` (zeilenweise, fremde Zeilen byte-gleich, geschrieben über `serializeFrontmatter`, das einen Wert nur
// quotet, wenn YAML es verlangt: `Person_k3x9m2ab7q <Person_k3x9m2ab7q_Mail>` bleibt ungequotet, gemessen in Etappe 0 (b), 2026-11-19). Eine Eigenschaft wie `up: "[[Max Mustermann]]"` bleibt, weil `transform`
// sie nicht ändert und sie dann gar nicht angefasst wird. Eine Blockliste bleibt eine Blockliste, eine Flow-Liste eine Flow-Liste.
//
// Zeilenenden und BOM: gearbeitet wird auf der Vergleichsform (ohne BOM, LF). `swapNote` des Kits schreibt in den Zeilenenden und mit dem BOM der Notiz zurück. Ein BOM vor dem ersten Zaun heißt für Obsidian
// „kein Frontmatter-Block“ (Kit `frontmatter.ts`); dann ist die ganze Notiz Text.
import { isRecord } from "./is-record";
import { locateFrontmatter, parseFrontmatter, type FmValue } from "./frontmatter";
import { patchFrontmatter } from "./frontmatter-patch";
import type { TransformPart, TransformRequest } from "./pseudonymizer-source";
import { escapeRegExp } from "./regexp-escape";
import { baseName } from "./rel-path";

const BOM = "﻿";

/** Wohin ein Teil gehört: eine Eigenschaft (`index` `null` bei einem Skalar, sonst der Platz in der Liste) oder der Text. */
export type PartTarget = { kind: "text" } | { kind: "property"; key: string; index: number | null };

/** Die Notiz, zerlegt. `work` ist der Text in der Vergleichsform; `parts` gehen an `transform`, `targets` sagt je Teil, wohin sein Ergebnis gehört. */
export interface NoteSplit {
  work: string;
  /** Hat die Notiz einen Frontmatter-Block (ohne BOM davor). */
  hasFrontmatter: boolean;
  /** Der Text hinter dem Block (die ganze Notiz ohne Block). */
  body: string;
  parts: TransformPart[];
  targets: ReadonlyMap<string, PartTarget>;
  /** Namen der Eigenschaften, die ausgelassen wurden, weil der gelesene Wert nicht der ganze Wert ist (B1). Nie ein Wert. */
  skipped: string[];
  /** Eigenschaften mit ihrem gelesenen Wert; Listen, die als Blockliste geschrieben stehen, in `blockLists`. */
  data: Readonly<Record<string, FmValue>>;
  blockLists: ReadonlySet<string>;
}

/** Was ein YAML-Leser nicht als Text liest: Datum, Datum mit Uhrzeit, Uhrzeit, Wahrheitswert, `null`. Diese Werte gehen nie an `transform`. */
const NOT_TEXT = /^(?:true|false|null|yes|no|on|off|~|\d{4}-\d{2}-\d{2}(?:[T ]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:\s?(?:Z|[+-]\d{2}(?::?\d{2})?))?)?|\d{1,2}:\d{2}(?::\d{2})?)$/i;
const isText = (v: string): boolean => v.trim() !== "" && !NOT_TEXT.test(v.trim());

/** Eigenschaften, deren Werte kein Leerzeichen vertragen: Obsidian läse den Tag oder die Klasse nicht mehr. */
const NO_SPACE_KEY = /^(?:tags?|cssclass(?:es)?)$/i;
export const isNoSpaceProperty = (key: string): boolean => NO_SPACE_KEY.test(key.trim());

const NAMED_VALUE = /^([\p{L}\p{N}_][\p{L}\p{M}\p{N}_ .-]*?):[ \t]*(.*)$/u;
const LISTED_VALUE = /^[ \t]*-[ \t]+(.*)$/;

/** Ein Wert im Frontmatter-Block: seine Eigenschaft und wo er im ganzen Text beginnt. */
export interface PropertyValue { key: string; from: number; value: string }

/** Die Werte im Frontmatter-Block mit ihrer Stelle im ganzen Text und der Eigenschaft, zu der sie gehören. */
export function frontmatterValues(text: string): PropertyValue[] {
  const fm = locateFrontmatter(text);
  if (fm === null || fm.empty) return [];
  const out: PropertyValue[] = [];
  let lineStart = fm.open.length;
  let key = "";
  for (const line of fm.raw.split("\n")) {
    const content = line.endsWith("\r") ? line.slice(0, -1) : line;
    const named = NAMED_VALUE.exec(content);
    if (named !== null) key = named[1] ?? "";
    const m = named ?? LISTED_VALUE.exec(content);
    if (m !== null) {
      const value = m[m.length - 1] ?? "";
      out.push({ key, from: lineStart + content.length - value.length, value });
    }
    lineStart += line.length + 1;
  }
  return out;
}

/** Die Werte der Eigenschaften, die kein Leerzeichen vertragen (`tags`, `cssclasses`). */
export const noSpaceValueSpans = (text: string): { start: number; end: number }[] =>
  frontmatterValues(text).filter((v) => isNoSpaceProperty(v.key)).map(({ from, value }) => ({ start: from, end: from + value.length }));

/** Die Vergleichsform eines Notiztexts: ohne BOM, `\r\n` als `\n` (dieselbe wie im Kit-`swapNote`). */
function plain(text: string): string {
  return (text.startsWith(BOM) ? text.slice(1) : text).replace(/\r\n/g, "\n");
}

/** Der Wert des Kit-Lesers ist der ganze Wert, wenn der Cache von Obsidian dasselbe liefert: gleicher Text oder gleiche flache Liste von Texten. Alles andere (anderer Wert, anderer Typ, fehlt) ist „nicht flach“. */
function isWholeValue(read: FmValue, cached: unknown): boolean {
  if (typeof read === "string") return typeof cached === "string" && cached === read;
  if (Array.isArray(read)) return Array.isArray(cached) && cached.length === read.length && read.every((x, i) => typeof cached[i] === "string" && cached[i] === x);
  return false;
}

/** Das gelesene Objekt des Blocks, sonst `null` (kein Block, Leser wirft, Ergebnis ist kein Objekt). */
function readCache(reader: ((yaml: string) => unknown) | Readonly<Record<string, unknown>> | null | undefined, block: string | null): Readonly<Record<string, unknown>> | null {
  if (reader === null || reader === undefined) return null;
  let v: unknown = reader;
  if (typeof reader === "function") {
    if (block === null) return null;
    try { v = reader(block); } catch { return null; }
  }
  return isRecord(v) ? v : null;
}

/** `reader` liest den YAML-Text des Blocks (Obsidians `parseYaml`), oder es ist schon das geparste Objekt (Tests); `undefined`/`null`, ein Wurf und alles, was kein Objekt ist, heißen: keine Eigenschaft ist belegt flach. */
export function splitNote(text: string, reader: ((yaml: string) => unknown) | Readonly<Record<string, unknown>> | null | undefined): NoteSplit {
  const work = plain(text);
  const span = text.startsWith(BOM) ? null : locateFrontmatter(work);
  const cache = readCache(reader, span === null ? null : span.raw);
  const fm = span === null ? { data: {} as Record<string, FmValue>, order: [] as string[] } : parseFrontmatter(work);
  const body = span === null ? work : work.slice(span.bodyFrom);
  const parts: TransformPart[] = [];
  const targets = new Map<string, PartTarget>();
  const blockLists = new Set<string>();
  const skipped: string[] = [];
  fm.order.forEach((key, i) => {
    const v = fm.data[key];
    if (v === undefined) return;
    const sendable = Array.isArray(v) ? v.some(isText) : typeof v === "string" && isText(v);
    if (!sendable) return;
    const cached = cache !== null && cache !== undefined && Object.hasOwn(cache, key) ? cache[key] : undefined;
    if (!isWholeValue(v, cached)) { skipped.push(key); return; }
    const tight = isNoSpaceProperty(key) ? { noSpace: true } : {};
    if (Array.isArray(v)) {
      if (span !== null && new RegExp(`^${escapeRegExp(key)}:[ \\t]*$`, "m").test(span.raw)) blockLists.add(key);
      v.forEach((item, n) => {
        if (!isText(item)) return;
        const id = `p${String(i)}.${String(n)}`;
        parts.push({ id, kind: "line", value: item, ...tight });
        targets.set(id, { kind: "property", key, index: n });
      });
    } else if (typeof v === "string" && isText(v)) {
      const id = `p${String(i)}`;
      parts.push({ id, kind: "line", value: v, ...tight });
      targets.set(id, { kind: "property", key, index: null });
    }
  });
  if (body.trim() !== "") {
    parts.push({ id: "text", kind: "text", value: body });
    targets.set("text", { kind: "text" });
  }
  return { work, hasFrontmatter: span !== null, body, parts, targets, skipped, data: fm.data, blockLists };
}

export type Rewritten = { ok: true; text: string } | { ok: false };

/** Der neue Gesamttext aus den Ergebnissen von `transform` (in der Vergleichsform). `{ ok: false }`, wenn eine Eigenschaft sich nicht sicher umschreiben lässt: dann wird gar nichts geschrieben.
 *  Ein Ergebnis, das dem Original gleicht, ändert nichts (der Text kommt dann unverändert zurück). */
export function rewriteNote(split: NoteSplit, results: readonly { id: string; value: string }[]): Rewritten {
  const lists = new Map<string, string[]>();
  const scalars = new Map<string, string>();
  let body = split.body;
  for (const r of results) {
    const target = split.targets.get(r.id);
    if (target === undefined) continue;
    if (target.kind === "text") { body = r.value; continue; }
    const original = split.data[target.key];
    if (target.index === null) {
      if (r.value !== original) scalars.set(target.key, r.value);
      continue;
    }
    if (!Array.isArray(original)) continue;
    const current = lists.get(target.key) ?? [...original];
    current[target.index] = r.value;
    lists.set(target.key, current);
  }
  const changedLists = [...lists].filter(([key, value]) => {
    const original = split.data[key];
    return Array.isArray(original) && (original.length !== value.length || original.some((x, i) => x !== value[i]));
  });

  let text = split.work;
  if (scalars.size > 0 || changedLists.length > 0) {
    // Schlüssel, die der Schreiber nicht ausnimmt (`created` etc.), gehen hier durch: ein Text-Wert, der sich ändert, wird geschrieben.
    const flow: Record<string, FmValue> = Object.fromEntries(scalars);
    const block: Record<string, FmValue> = {};
    for (const [key, value] of changedLists) (split.blockLists.has(key) ? block : flow)[key] = value;
    for (const [set, listStyle] of [[flow, "flow"], [block, "block"]] as const) {
      if (Object.keys(set).length === 0) continue;
      const r = patchFrontmatter(text, { set, protect: [], onlyExisting: true, listStyle });
      if (!r.ok) return { ok: false };
      text = r.content;
    }
  }
  const bodyFrom = split.hasFrontmatter ? (locateFrontmatter(text)?.bodyFrom ?? -1) : 0;
  if (bodyFrom < 0) return { ok: false };
  return { ok: true, text: text.slice(0, bodyFrom) + body };
}

/** Ab so vielen Ziffern kann eine Zahl eine Telefonnummer oder Kennung sein. */
const LONG_NUMBER_DIGITS = 6;
const KEY_LINE = /^[^\s#-][^:]*:(?:[ \t].*)?$/;
const ITEM_LINE = /^[ \t]*-(?:[ \t].*)?$/;
/** Ein Wert, der als Ganzes in Anführungszeichen steht: ein `#` darin ist Text, kein Kommentar. */
const QUOTED_WHOLE = /^(?:[^\s#-][^:]*:|[ \t]*-)[ \t]+(?:"(?:\\.|[^"\\])*"|'(?:''|[^'])*')[ \t]*$/;
const HASH_AFTER_BLANK = /(?:^|[ \t])#/;

/** Ist der Frontmatter-Block einer zerlegten Notiz VOLLSTÄNDIG an den Pseudonymizer gegangen? `splitNote` sendet nur, was es sicher zurückschreiben kann; der Rest bliebe
 *  im Klartext stehen. Wer „nichts Ungeprüftes schreiben“ zusagt, muss das vorher wissen. Geprüft wird gegen den YAML-Leser, nicht gegen den Kit-Leser allein: der übergeht zum Beispiel
 *  gequotete Schlüssel ganz, sie stünden dann weder in den Teilen noch in `skipped`. Im Zweifel `false`. Schlüsselnamen selbst werden nicht geprüft.
 *
 * `reader` ist Obsidians `parseYaml`.
 *  @example frontmatterCovered(splitNote(text, parseYaml), parseYaml); // false bei verschachtelten Werten, Kommentaren, Fortsetzungszeilen */
export function frontmatterCovered(split: NoteSplit, reader: (yaml: string) => unknown): boolean {
  if (!split.hasFrontmatter) return true;
  const raw = locateFrontmatter(split.work)?.raw;
  if (raw === undefined) return false;
  if (raw.trim() === "") return true;
  for (const line of raw.split("\n")) {
    if (line.trim() === "") continue;
    if (!KEY_LINE.test(line) && !ITEM_LINE.test(line)) return false;
    if (HASH_AFTER_BLANK.test(line) && !QUOTED_WHOLE.test(line)) return false;
  }
  let parsed: unknown;
  try { parsed = reader(raw); } catch { return false; }
  if (!isRecord(parsed)) return false;

  const sent = new Map<string, string>();
  for (const part of split.parts) {
    const target = split.targets.get(part.id);
    if (target?.kind === "property") sent.set(JSON.stringify([target.key, target.index]), part.value);
  }
  const covered = (value: unknown, key: string, index: number | null): boolean => {
    if (value === null || value === undefined || typeof value === "boolean" || value instanceof Date) return true;
    if (typeof value === "number") return String(value).replace(/\D/g, "").length < LONG_NUMBER_DIGITS;
    if (typeof value !== "string") return false;
    return !isText(value) || sent.get(JSON.stringify([key, index])) === value;
  };
  return Object.entries(parsed).every(([key, value]) => (Array.isArray(value) ? value.every((item, i) => covered(item, key, i)) : covered(value, key, null)));
}

/** Die Id des Teils mit dem Dateinamen; die Ids aus `splitNote` sind `text` und `p…`. */
export const NOTE_NAME_PART_ID = "name";

/** Die unbeaufsichtigte `transform`-Anfrage zu einer Notiz: Text, Text-Eigenschaften und Dateiname. Der Pfad ist der Dokument-Schlüssel; `caller` ist die Plugin-ID des Aufrufers. */
export function noteTransformRequest(caller: string, path: string, split: NoteSplit): TransformRequest {
  const name: TransformPart = { id: NOTE_NAME_PART_ID, kind: "filename", value: baseName(path) };
  return { caller, documentKey: path, interactive: false, title: baseName(path), parts: [...split.parts, name] };
}
