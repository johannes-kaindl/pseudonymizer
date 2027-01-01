// vendored from obsidian-kit@0.178.0, src/apps/pseudonymizer/core/batch-scan.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Sammeln und Entscheiden für einen Lauf über viele Notizen (Spec pseudonymisierung-im-stapel §4 Schritte 2 und 3). Rein: kein `obsidian`-Import, nichts wird geschrieben.
// Die offenen Funde aller Notizen werden je WERT vereinigt (`candidateKey`): eine Karte, eine Antwort. Die Antworten gehen als EINE neue Tabelle in EIN `persist`.
import { PSEUDONYMIZER_PLUGIN_ID, type TransformPart, type TransformRequest } from "../../../kit/pseudonymizer-source";
import type { PlaceholderTable } from "../../../kit/placeholder-table";
import { buildCards, contextOf, type ReviewCard } from "./review-model";
import { applyPlan, candidateKey, type Answer, type Candidate, type CandidateKind } from "./transform";

const MAX_CONTEXTS = 3;

/** Ein offener Wert über alle Notizen: `files` die betroffenen Notizen, `count` die Fundstellen, `contexts` die ersten drei Zeilen. */
export interface OpenValue {
  key: string;
  value: string;
  kind: CandidateKind;
  confidence: number;
  suggestedOwner: string | null;
  files: string[];
  count: number;
  contexts: { path: string; before: string; hit: string; after: string }[];
  /** Ähnelt einem bekannten Namen (`name-variants.ts`). `only`: weder ein Erkenner noch die Modell-Prüfung hat den Wert gefunden; dann ändert sich ohne „Ersetzen“ oder „immer lassen“ nichts. */
  variant?: { entry: string | null; name: string; only: boolean };
}

/** Nimmt die offenen Funde einer Notiz in die Sammlung auf. */
export function addOpenValues(into: Map<string, OpenValue>, path: string, parts: readonly TransformPart[], candidates: readonly Candidate[]): void {
  for (const c of candidates) {
    const key = candidateKey(c);
    let had = into.get(key);
    if (had === undefined) {
      had = { key, value: c.value, kind: c.kind, confidence: c.confidence, suggestedOwner: c.suggestedOwner, files: [], count: 0, contexts: [] };
      into.set(key, had);
    }
    // Ein Erkenner fand den Wert: ab jetzt gilt für ihn die Vorgabe der Engine.
    if (had.variant?.only === true) {
      had.variant = { ...had.variant, only: false };
      had.kind = c.kind;
      had.confidence = c.confidence;
    }
    had.suggestedOwner ??= c.suggestedOwner;
    had.count++;
    if (had.files[had.files.length - 1] !== path) had.files.push(path);
    if (had.contexts.length < MAX_CONTEXTS) had.contexts.push({ path, ...contextOf(parts, c) });
  }
}

const candidateOf = (o: OpenValue): Candidate => ({ value: o.value, kind: o.kind, partId: "", start: 0, end: o.value.length, confidence: o.confidence, suggestedOwner: o.suggestedOwner });

/** Die Karten der Gesamtprüfung mit den Vorgaben des Prüffensters (`ownerOptions`, `answersOf` gelten unverändert). Zahlen und Kontext stehen am `OpenValue` mit demselben `key`.
 *  Ein Fund der Regeln oder des Modells, der einem bekannten Namen ähnelt, bleibt bei „Neue Person“ und trägt nur den Hinweis: zwei Einträge einer Person lassen sich später zusammenführen, zwei vermischte Personen stehen falsch in jeder geschriebenen Notiz. */
export function openCards(open: readonly OpenValue[], table: PlaceholderTable): ReviewCard[] {
  const variants = new Map(open.flatMap((o) => (o.variant?.only === true ? [[o.key, o.variant.entry] as const] : [])));
  return buildCards(open.map(candidateOf), table).map((card): ReviewCard => {
    const entry = variants.get(card.key);
    // Gleichstand (`null`): kein Eintrag vorgewählt.
    return entry === undefined ? card : { ...card, way: "keep-here", ...(entry === null ? {} : { owner: `entry:${entry}` }) };
  });
}

/** Die Tabelle nach allen Antworten, oder `null`, wenn die Tabelle einen Schritt ablehnt (dann ändert sich nichts). Ohne Antwort gilt die Vorgabe der Engine.
 *  „Hier lassen“ gilt für jede betroffene Notiz; Ersetzen und „immer lassen“ laufen zusammen, damit ein Besitzervorschlag den Namen desselben Laufs findet. */
export function decisionsTable(table: PlaceholderTable, open: readonly OpenValue[], answers: ReadonlyMap<string, Answer>, newId: () => string, lang: "de" | "en"): PlaceholderTable | null {
  const apply = (base: PlaceholderTable, documentKey: string, candidates: Candidate[]): PlaceholderTable | null => {
    const req: TransformRequest = { caller: PSEUDONYMIZER_PLUGIN_ID, documentKey, interactive: false, parts: [] };
    const r = applyPlan(req, { replacements: new Map(), candidates, edits: [], entities: [] }, base, answers, newId, lang);
    return r.ok ? r.table : null;
  };
  const here = (o: OpenValue): boolean => answers.get(o.key)?.action === "keep-here";
  // Eine reine Variante ist ein Vorschlag: nur ein ausdrückliches „Ersetzen“ oder „immer lassen“ zählt, sonst bleibt die Tabelle, wie sie ist.
  const chosen = open.filter((o) => {
    const action = answers.get(o.key)?.action;
    return o.variant?.only !== true || action === "replace" || action === "keep-always";
  });
  if (chosen.length === 0) return table;
  let next = apply(table, "batch", chosen.filter((o) => !here(o)).map(candidateOf));
  for (const o of chosen.filter(here)) {
    for (const path of o.files) {
      if (next === null) return null;
      next = apply(next, path, [candidateOf(o)]);
    }
  }
  return next;
}
