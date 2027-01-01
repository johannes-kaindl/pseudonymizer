// vendored from obsidian-kit@0.178.0, src/apps/pseudonymizer/core/batch-source.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Quelle eines Laufs über viele Notizen (Spec pseudonymisierung-im-stapel §4 Schritt 1). Rein: die Dateiliste kommt vom Aufrufer.
import { selectCandidates, type FileCandidate, type FileFilter } from "../../../kit/file-filter";
import { isInFolder } from "../../../kit/folder-scope";

/** Warum eine Datei im Geltungsbereich nicht angefasst wird. `mail`, `not-text` und `unreadable` zeigen sich erst beim Lesen; `properties` nur beim Import (Eigenschaften, die nicht vollständig geprüft werden können). */
export type SkipReason = "mail" | "table-folder" | "config-folder" | "omitted" | "not-text" | "unreadable" | "busy" | "properties" | "unchecked";

export interface SkippedFile { path: string; reason: SkipReason }

/** Was nie Teil eines Laufs ist: der Ordner der Tabelle, der Konfigurationsordner und die Ordner der Einstellung „Auslassen“. */
export interface SourceRules { tableFolder: string; configDir: string; omitFolders: readonly string[] }

/** `paths`: die Markdown-Notizen des Laufs; `uncovered`: Nicht-Markdown im Geltungsbereich („nicht erfasst“: Anhänge, Canvas, Base, PDF). */
export interface SourceSelection { paths: string[]; skipped: SkippedFile[]; uncovered: string[] }

const inside = (path: string, folder: string): boolean => folder !== "" && isInFolder(path, folder, { root: true, recursive: true });

/** Ordner-Lauf: `{ ...EMPTY_FILE_FILTER, folder }` (rekursiv); Vault-Lauf: `EMPTY_FILE_FILTER`. */
export function selectSources(files: readonly FileCandidate[], filter: FileFilter, rules: SourceRules): SourceSelection {
  const out: SourceSelection = { paths: [], skipped: [], uncovered: [] };
  for (const path of selectCandidates([...files], filter)) {
    if (inside(path, rules.configDir)) out.skipped.push({ path, reason: "config-folder" });
    else if (inside(path, rules.tableFolder)) out.skipped.push({ path, reason: "table-folder" });
    else if (rules.omitFolders.some((f) => inside(path, f))) out.skipped.push({ path, reason: "omitted" });
    else if (!/\.md$/i.test(path)) out.uncovered.push(path);
    else out.paths.push(path);
  }
  return out;
}
