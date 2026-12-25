// vendored from obsidian-kit@0.171.0, src/pure/placeholder-gap.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Platzhalter dürfen nicht an ihren Nachbarn kleben, sonst liest `findPlaceholders` sie nicht mehr (aus der App `pseudonymizer`). Rein: kein `obsidian`-Import.
import { wordRunsAfter, wordRunsBefore, type Edit } from "./placeholder";
import type { TextRange } from "./replaceable-spans";

/** Darf neben `at` kein Abstand stehen, sagt die Antwort, warum (`null`: Er darf). `lead` und `tail`: Auf dieser Seite klebt etwas an der Stelle. */
export type GapRefusal<P> = (at: TextRange, lead: boolean, tail: boolean) => P | null;

/** Steht direkt neben einer Ersetzung ein Buchstabe oder eine Ziffer (`…00BIC`, `ИНН6592…`) oder die nächste Ersetzung, fände der Rückweg den Platzhalter nicht: Dann kommt `gap` dazwischen.
 *  Nicht ersetzen wäre schlechter, die Nummer bliebe als Klartext stehen. Nur wo `solid` etwas nennt, bleibt sie und steht in `stuck`. `spaced`: die Ersetzungen, neben denen `gap` dazukam.
 *  Ein Unterstrich daneben gilt hier nicht als klebend: Wer ersetzt, sorgt selbst dafür (App `pseudonymizer`: `emphasisEdits` macht ihn zu `*`), und `marked` sagt, wo das geschieht; auch das änderte eine
 *  Fußnotenmarke oder eine Eigenschaft. */
export function apart<E extends Edit, P = never>(text: string, edits: readonly E[], gap: string, solid: GapRefusal<P> = () => null, marked: (at: TextRange) => boolean = () => false): { edits: E[]; spaced: E[]; stuck: { edit: E; place: P }[] } {
  const sorted = [...edits].sort((a, b) => a.start - b.start || a.end - b.end);
  const out = { edits: [] as E[], spaced: [] as E[], stuck: [] as { edit: E; place: P }[] };
  /** Bis hierher reicht die letzte Ersetzung; ihr Abstand steht schon hinter ihr, wenn die nächste direkt anschließt. */
  let done = -1;
  sorted.forEach((e, i) => {
    const lead = sorted[i - 1]?.end === e.start || (text.charAt(e.start - 1) !== "_" && wordRunsBefore(text, e.start));
    const tail = sorted[i + 1]?.start === e.end || (text.charAt(e.end) !== "_" && wordRunsAfter(text, e.end));
    const place = lead || tail || marked(e) ? solid(e, lead, tail) : null;
    if (place !== null) { out.stuck.push({ edit: e, place }); return; }
    const before = lead && done !== e.start ? gap : "";
    const after = tail ? gap : "";
    if (before + after !== "") out.spaced.push(e);
    out.edits.push({ ...e, insert: before + e.insert + after });
    done = e.end;
  });
  return out;
}
