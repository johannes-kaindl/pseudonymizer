// vendored from obsidian-kit@0.161.7, src/apps/pseudonymizer/obsidian/pattern-file.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Liest die Muster-Datei aus dem Vault (nur über den Adapter, nie außerhalb) und hält das geprüfte Ergebnis, solange sich der Inhalt nicht ändert.
import type { App } from "obsidian";
import { buildPatternSet, failedPatternSet, type PatternSet } from "../core/patterns";

/** `null`: keine Muster-Datei eingestellt. Eine eingestellte, die fehlt oder nicht gilt, ergibt eine Menge mit `fileError` (dann gilt kein Text als geprüft). */
export type PatternLoader = () => Promise<PatternSet | null>;

export function createPatternLoader(app: App, path: () => string, now: () => number = () => Date.now()): PatternLoader {
  let cache: { content: string; set: PatternSet } | null = null;
  return async () => {
    const file = path();
    if (file === "") return null;
    let content: string;
    try {
      content = await app.vault.adapter.read(file);
    } catch {
      return failedPatternSet("missing", now);
    }
    if (cache?.content !== content) cache = { content, set: buildPatternSet(content, now) };
    return cache.set;
  };
}
