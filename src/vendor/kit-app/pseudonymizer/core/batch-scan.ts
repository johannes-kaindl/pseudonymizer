// vendored from obsidian-kit@0.154.0, src/apps/pseudonymizer/core/batch-scan.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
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
    had.suggestedOwner ??= c.suggestedOwner;
    had.count++;
    if (had.files[had.files.length - 1] !== path) had.files.push(path);
    if (had.contexts.length < MAX_CONTEXTS) had.contexts.push({ path, ...contextOf(parts, c) });
  }
}

const candidateOf = (o: OpenValue): Candidate => ({ value: o.value, kind: o.kind, partId: "", start: 0, end: o.value.length, confidence: o.confidence, suggestedOwner: o.suggestedOwner });

/** Die Karten der Gesamtprüfung mit den Vorgaben des Prüffensters (`ownerOptions`, `answersOf` gelten unverändert). Zahlen und Kontext stehen am `OpenValue` mit demselben `key`. */
export function openCards(open: readonly OpenValue[], table: PlaceholderTable): ReviewCard[] {
  return buildCards(open.map(candidateOf), table);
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
  let next = apply(table, "batch", open.filter((o) => !here(o)).map(candidateOf));
  for (const o of open.filter(here)) {
    for (const path of o.files) {
      if (next === null) return null;
      next = apply(next, path, [candidateOf(o)]);
    }
  }
  return next;
}
