// vendored from obsidian-kit@0.161.2, src/pure/held-places.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Herkunft: `apps/docs-mirror/obsidian/protect` (Welle 47, Gegenprüfung des ganzen Ergebnisses), hier gehoben für den zweiten Verbraucher `apps/pseudonymizer` (Lauf über Ordner und Vault).
//
// Die Ersetzung durch den Pseudonymizer lässt Code, Link-Ziele, URLs, Tags, Kommentare und Eigenschaftsnamen aus. Wer wissen will, ob dort ein bekannter Wert oder offener Fund steht,
// schickt das fertige Ergebnis ein zweites Mal als EIN Teil der Art `filename` an ihn (ohne geschützte Bereiche, Platzhalter zählen nicht): würde er etwas ändern oder meldet er einen
// offenen Fund, steht dort etwas. Der Aufruf selbst bleibt beim Verbraucher; hier stehen der Prüfteil und die Zuordnung zur Art der Stelle. Kein Ergebnis trägt Klartext.
import { listProtectedSpans, type ProtectedKind } from "./replaceable-spans";
import { locateFrontmatter } from "./frontmatter";
import type { TransformPart } from "./pseudonymizer-source";

/** Die Art einer Stelle, an der nichts ersetzt wird und doch ein bekannter Wert oder offener Fund steht. Nie ein Wert. `outside`: die Art ließ sich nicht sicher bestimmen. */
export type HeldPlace = "property-name" | "comment" | "code" | "link" | "tag" | "outside";

/** Antwort der Prüfung eines Teils: unverändert, etwas steht noch da, keine Antwort. */
export type HeldCheck = "clean" | "found" | "failed";

/** Die Reihenfolge ist die der Anzeige. */
const PLACE_KINDS: readonly (readonly [HeldPlace, readonly ProtectedKind[]])[] = [
  ["property-name", []],
  ["comment", ["comment"]],
  ["code", ["fence", "inline-code"]],
  ["link", ["wikilink", "embed", "link-target", "url"]],
  ["tag", ["tag"]],
];
/** Zwischen zwei Ausschnitten: so entsteht über die Naht hinweg kein Treffer. */
const SEAM = "\n;\n";

/** Markdown schreibt ein Leerzeichen im Link-Ziel als `%20`: der Text wird zusätzlich entschlüsselt geprüft. */
function decodePercent(text: string): string {
  return text.replace(/(?:%[0-9a-f]{2})+/gi, (run) => {
    try { return decodeURIComponent(run); } catch { return run; }
  });
}

/** Der Prüfteil zu einem Text: `.md` dahinter, sonst läse die Engine das Ende des Texts als Dateiendung und übersähe es. */
export function checkPart(id: string, text: string): TransformPart {
  const decoded = decodePercent(text);
  return { id, kind: "filename", value: `${decoded === text ? text : `${text}${SEAM}${decoded}`} .md` };
}

/** Je Art die Ausschnitte des Texts: die Eigenschaftsnamen, und aus Eigenschaftswerten und Text die geschützten Bereiche dieser Art. */
function snippetsByPlace(text: string): [HeldPlace, string][] {
  const block = text.startsWith("---") ? locateFrontmatter(text) : null;
  const names: string[] = [];
  const values = (block?.raw ?? "").split("\n").map((line) => {
    const key = /^[ \t]*([^\s#-][^:]*):/.exec(line);
    if (key === null) return line;
    names.push(key[1] ?? "");
    return line.slice(key[0].length);
  }).join("\n");
  const regions = [values, block === null ? text : text.slice(block.bodyFrom)];
  const found = regions.flatMap((region) => listProtectedSpans(region, { allow: ["mailto-target"] }).map((s) => ({ kind: s.kind, text: region.slice(s.start, s.end) })));
  return PLACE_KINDS.map(([place, kinds]): [HeldPlace, string] => [place, (place === "property-name" ? names : found.filter((s) => kinds.includes(s.kind)).map((s) => s.text)).join(SEAM)]);
}

/** Wo in einem beanstandeten Text der Wert steht: je Art eine eigene Prüfung (ein offener Fund gilt für den ganzen Teil). Im Zweifel `outside`.
 *  @example await locateHeldPlaces("%% Erika %%", ask); // ["comment"] */
export async function locateHeldPlaces(text: string, check: (part: TransformPart) => Promise<HeldCheck>, id = "check"): Promise<HeldPlace[]> {
  const places: HeldPlace[] = [];
  for (const [place, snippets] of snippetsByPlace(text)) {
    if (snippets === "") continue;
    const answer = await check(checkPart(id, snippets));
    if (answer === "failed") break;
    if (answer === "found") places.push(place);
  }
  return places.length > 0 ? places : ["outside"];
}
