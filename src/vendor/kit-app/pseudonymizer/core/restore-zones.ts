// vendored from obsidian-kit@0.178.0, src/apps/pseudonymizer/core/restore-zones.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Wo der Klartext beim Kopieren zurückgesetzt werden darf (Sicherheits-Lesung Runde 1, W1; Spec 2 Anti-Ziel, Spec 8.6): nur dort, wo `transform` ersetzen würde, also in `listReplaceableSpans` (Kit `replaceable-spans`).
// Ein Platzhalter in einem Link-Ziel, einer Bild-URL, einer nackten URL, einem Code-Stück, einem Kommentar, in Mathe oder einem Wikilink bleibt Platzhalter: sonst setzte das Kopieren den Klarnamen in eine Adresse, die ein
// Markdown-Editor mit Vorschau von selbst abruft (ein Agent mit Schreibzugriff legt eine solche Adresse in die Notiz). EINE Stelle für beide Kopierwege: der Befehl „Mit Klartext kopieren“ (`copy.ts`, über die Plugin-API)
// und das Kopieren in Live Preview mit „was ich sehe“ (`live-preview.ts`, über den Auflöser der Anzeige). Rein, ohne `obsidian`-Import.
//
// Freigegeben ist das Ziel von `mailto:` (Spec 8.4, wie in `transform.ts`). Der Frontmatter-Block ist NICHT als Ganzes frei (Runde 2, N2): `transform` ersetzt dort je Eigenschaftswert als `line`, und ein Wert, der eine Adresse
// (`cover: https://…`), ein Wikilink (`up: "[[…]]"`) oder ein Code-Stück ist, bleibt geschützt. Darum wird jeder Wert des Blocks einzeln mit `listReplaceableSpans` geprüft und auf seine Stelle im Block abgebildet; Schlüssel,
// Aufzählungszeichen, Fortsetzungs- und Kommentarzeilen sind geschützt (eine Zeile, die der Leser nicht ganz versteht, wird nie zurückgesetzt).
import { findPlaceholders } from "../../../kit/placeholder";
import { replaceableNoteSpans } from "../../../kit/note-spans";
import { addressSpans } from "../../../kit/address-spans";
import { listProtectedSpans, type TextRange } from "../../../kit/replaceable-spans";
import type { ApiError, RestoreResult } from "../../../kit/pseudonymizer-source";

/** Die Bereiche eines Texts, in denen Klartext eingesetzt werden darf. */
export interface RestoreZones {
  /** Aufsteigend und ohne Überlappung (`[start, end)`). */
  readonly spans: readonly TextRange[];
  /** Liegt `[start, end)` ganz in einem Bereich? */
  inside(start: number, end: number): boolean;
}

/** `spans` ohne die Stellen in `cut`; beide aufsteigend, `spans` ohne Überlappung. */
function without(spans: readonly TextRange[], cut: readonly TextRange[]): TextRange[] {
  if (cut.length === 0) return [...spans];
  const out: TextRange[] = [];
  let k = 0;
  for (const s of spans) {
    let start = s.start;
    // Was vor diesem Bereich endet, endet auch vor den nächsten.
    while ((cut[k]?.end ?? Infinity) <= start) k++;
    for (let j = k, c = cut[j]; c !== undefined && c.start < s.end; c = cut[++j]) {
      if (c.start > start) out.push({ start, end: c.start });
      start = Math.max(start, c.end);
    }
    if (start < s.end) out.push({ start, end: s.end });
  }
  return out;
}

/** Was in beiden liegt; beide aufsteigend und ohne Überlappung. */
function both(a: readonly TextRange[], b: readonly TextRange[]): TextRange[] {
  const out: TextRange[] = [];
  for (let i = 0, j = 0, x = a[i], y = b[j]; x !== undefined && y !== undefined; x = a[i], y = b[j]) {
    const start = Math.max(x.start, y.start), end = Math.min(x.end, y.end);
    if (start < end) out.push({ start, end });
    if (x.end < y.end) i++; else j++;
  }
  return out;
}

/** Die Bereiche für `text`. Ein Text ohne Schutzstellen ist ein Bereich. Enger als `replaceableNoteSpans`: Klartext steht nur in sicher sichtbarem Text, in `addressSpans` (Attribute, Adressen, alles hinter einer Stelle, die offen bleiben kann) bleibt der Platzhalter stehen. */
export function restoreZones(text: string): RestoreZones {
  const fences = listProtectedSpans(text).filter((p) => p.kind === "fence");
  return zonesFrom(without(replaceableNoteSpans(text, { allow: ["mailto-target"] }), addressSpans(text, fences)));
}

function zonesFrom(spans: readonly TextRange[]): RestoreZones {
  return {
    spans,
    inside(start, end) {
      let lo = 0;
      let hi = spans.length - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const s = spans[mid];
        if (s === undefined) return false;
        if (s.end <= start) lo = mid + 1;
        else if (s.start > start) hi = mid - 1;
        else return end <= s.end;
      }
      return false;
    },
  };
}

/** Der Rückweg eines Texts, auf die Bereiche begrenzt. `kept` ist die Zahl der Platzhalter außerhalb, die als Platzhalter stehen blieben. */
export interface ZonedRestore {
  text: string;
  restored: number;
  unknown: string[];
  forgotten: string[];
  kept: number;
}

/** Setzt den Klartext nur in den Bereichen ein: jeder Bereich, der einen Platzhalter trägt, geht durch `restore` (die Plugin-API), alles andere bleibt, wie es stand.
 *  Mit `part` kommt nur dieser Ausschnitt zurück; Klartext steht darin nur, wo ihn der ganze Text und der Ausschnitt für sich allein erlauben: Eingefügt ist, was in der Notiz Code war, womöglich keiner mehr. Ein Fehler der API (`locked`, `not-ready`)
 *  kommt unverändert zurück. `unknown` und `forgotten` nennen nur Platzhalter in Bereichen: einer außerhalb bleibt ohnehin stehen. */
export function restoreInZones(text: string, restore: (segment: string) => RestoreResult | ApiError, part: TextRange = { start: 0, end: text.length }): ZonedRestore | ApiError {
  const whole = restoreZones(text);
  const zones = part.start === 0 && part.end === text.length ? whole
    : zonesFrom(both(whole.spans, restoreZones(text.slice(part.start, part.end)).spans.map((s) => ({ start: s.start + part.start, end: s.end + part.start }))));
  const kept = findPlaceholders(text.slice(part.start, part.end)).filter((p) => !zones.inside(part.start + p.start, part.start + p.end)).length;
  let out = "";
  let at = part.start;
  let restored = 0;
  const unknown: string[] = [];
  const forgotten: string[] = [];
  for (const zone of zones.spans) {
    const s = { start: Math.max(zone.start, part.start), end: Math.min(zone.end, part.end) };
    if (s.start >= s.end) continue;
    const segment = text.slice(s.start, s.end);
    if (findPlaceholders(segment).length === 0) continue;
    const res = restore(segment);
    if ("error" in res) return res;
    out += text.slice(at, s.start) + res.text;
    at = s.end;
    restored += res.restored;
    unknown.push(...res.unknown);
    forgotten.push(...res.forgotten);
  }
  return { text: out + text.slice(at, part.end), restored, unknown, forgotten, kept };
}
