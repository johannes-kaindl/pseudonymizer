// vendored from code-kit@0.131.1, src/ts/pure/file-filter.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Origin: obsidian-plugins `obsidian-kit/src/apps/transmute/core/vault/scope.ts`, moved for the second user (the pseudonymizer). The code is the
// original's; `VaultFilter` is `FileFilter`, `Candidate` is `FileCandidate`, `EMPTY_FILTER` is `EMPTY_FILE_FILTER`. The folder condition is
// `folder-scope` (`isInFolder` with `root: true`), so a path keeps its order (`pathsInFolder` would sort).
import { isInFolder } from "./folder-scope";

/** Which files a run over many files touches. All conditions that are set must hold. */
export type FileFilter = {
  /** null = everything. "" is the root and obeys `includeSubfolders` like any folder. */
  folder: string | null;
  includeSubfolders: boolean;
  /** With or without the leading `#`. */
  tag: string | null;
  field: { key: string; value: string } | null;
};

/** The metadata of one file, as the caller's adapter reads it. */
export type FileCandidate = {
  path: string;
  tags: string[];
  frontmatter: Record<string, unknown>;
};

export const EMPTY_FILE_FILTER: FileFilter = {
  folder: null,
  includeSubfolders: true,
  tag: null,
  field: null,
};

function normalizeTag(tag: string): string {
  return (tag.startsWith("#") ? tag.slice(1) : tag).toLowerCase();
}

/**
 * A filter tag also matches nested tags: #project matches #project/active.
 *
 * NOT the other way round: #project/active does not match a bare #project. Obsidian treats nested tags the same way, and whoever filters by the parent
 * means the family.
 */
function hasTag(tags: string[], wanted: string): boolean {
  const want = normalizeTag(wanted);
  return tags.some((t) => {
    const have = normalizeTag(t);
    return have === want || have.startsWith(`${want}/`);
  });
}

/**
 * A frontmatter value can be a scalar or a list.
 *
 * `status: active` and `status: [active, old]` are both common; a comparison that knows the scalar only drops the list notes from the run silently.
 */
function fieldMatches(value: unknown, wanted: string): boolean {
  if (Array.isArray(value)) return value.some((v) => fieldMatches(v, wanted));
  // Primitives only, on purpose: a nested object has no meaningful text, and `String(obj)` would be "[object Object]", which even matches a filter of that.
  if (typeof value === "string") return value.toLowerCase() === wanted.toLowerCase();
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value).toLowerCase() === wanted.toLowerCase();
  }
  return false;
}

/** Is the path in the folder? `folder-scope`: whole names, Unicode normal form C, a folder with `..` contains nothing. */
function inFolder(path: string, folder: string, includeSubfolders: boolean): boolean {
  return isInFolder(path, folder, { root: true, recursive: includeSubfolders });
}

/** The paths of the candidates that satisfy the filter, in the order given. */
export function selectCandidates(all: FileCandidate[], filter: FileFilter): string[] {
  return all
    .filter((cand) => {
      if (filter.folder !== null && !inFolder(cand.path, filter.folder, filter.includeSubfolders)) return false;
      if (filter.tag !== null && !hasTag(cand.tags, filter.tag)) return false;
      if (filter.field !== null && !fieldMatches(cand.frontmatter[filter.field.key], filter.field.value)) return false;
      return true;
    })
    .map((cand) => cand.path);
}
