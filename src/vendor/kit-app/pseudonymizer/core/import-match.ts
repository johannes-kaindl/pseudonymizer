// vendored from obsidian-kit@0.159.4, src/apps/pseudonymizer/core/import-match.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Die Ziel-Notiz zu einer importierten Datei finden (Spec pseudonymisierung-im-stapel §6, Zielregel „anhängen“). Rein: kein `obsidian`-Import.
// Gleich heißt: derselbe Tag und, wenn die Quelle eine Uhrzeit trägt, eine Uhrzeit der Ziel-Notiz höchstens `windowMinutes` davon entfernt. Über Mitternacht wird nicht gerechnet.
// Tag und Uhrzeit der Quelle: Feld `dateField`, sonst Datum im Dateinamen; Uhrzeit im Dateinamen, sonst im Feld `timeField`. Der Ziel-Notiz: `dateField`, sonst Datum in `timeField`, sonst im Namen; Uhrzeit aus
// `timeField`, sonst aus dem Namen.
import { isInFolder } from "../../../kit/folder-scope";
import type { FileCandidate } from "../../../kit/file-filter";
import type { ImportProfile } from "./settings";

export interface Stamp { date: string | null; /** Minuten seit Mitternacht. */ minutes: number | null }
/** `matches`: passende Ziel-Notizen (genau eine: sie gilt). `sameDay`: derselbe Tag, andere oder keine Uhrzeit (nur zur Auswahl). */
export interface TargetMatch { matches: string[]; sameDay: string[] }

// Ohne Lookbehind (iOS unter 16.4 kennt ihn nicht).
const DATE = /(?:^|\D)(\d{4}-\d{2}-\d{2})(?!\d)/;
const TIME = /(?:^|\D)([01]\d|2[0-3])[-.:_h]?([0-5]\d)(?!\d)/;

const textOf = (x: unknown): string => (typeof x === "string" ? x : "");
const dateIn = (x: unknown): string | null => DATE.exec(textOf(x))?.[1] ?? null;
function minutesIn(x: unknown): number | null {
  const t = TIME.exec(textOf(x).replace(/\d{4}-\d{2}-\d{2}/g, " "));
  return t === null ? null : Number(t[1]) * 60 + Number(t[2]);
}
const nameOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, "");

/** Tag und Uhrzeit einer Quelldatei. */
export function sourceStamp(profile: ImportProfile, name: string, frontmatter: Readonly<Record<string, unknown>>): Stamp {
  return {
    date: dateIn(frontmatter[profile.dateField]) ?? dateIn(nameOf(name)),
    minutes: minutesIn(nameOf(name)) ?? minutesIn(frontmatter[profile.timeField]),
  };
}

export function sameMoment(profile: ImportProfile, a: Stamp, b: Stamp): boolean {
  if (a.date === null || a.date !== b.date) return false;
  if (a.minutes === null) return true;
  return b.minutes !== null && Math.abs(a.minutes - b.minutes) <= profile.windowMinutes;
}

/** Die Ziel-Notizen aus den Suchordnern des Profils, je sortiert. */
export function matchTargets(profile: ImportProfile, source: Stamp, files: readonly FileCandidate[]): TargetMatch {
  const out: TargetMatch = { matches: [], sameDay: [] };
  if (source.date === null) return out;
  for (const file of files) {
    if (!/\.md$/i.test(file.path) || !profile.searchFolders.some((f) => isInFolder(file.path, f, { root: true, recursive: true }))) continue;
    const fm = file.frontmatter;
    const target: Stamp = {
      date: dateIn(fm[profile.dateField]) ?? dateIn(fm[profile.timeField]) ?? dateIn(nameOf(file.path)),
      minutes: minutesIn(fm[profile.timeField]) ?? minutesIn(nameOf(file.path)),
    };
    if (sameMoment(profile, source, target)) out.matches.push(file.path);
    else if (target.date === source.date) out.sameDay.push(file.path);
  }
  out.matches.sort();
  out.sameDay.sort();
  return out;
}
