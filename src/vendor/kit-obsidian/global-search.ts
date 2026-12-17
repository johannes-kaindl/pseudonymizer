// vendored from obsidian-kit@0.159.5, src/obsidian/global-search.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** global-search — opens Obsidian's built-in search (core plugin `global-search`) with a query. That interface is not public API, so the
 *  access lives here alone: every step is optional and a failure is `false`, never an exception. Lifted from app `pseudonymizer`. */
import type { App } from "obsidian";

interface GlobalSearchLike { openGlobalSearch?: (query: string) => void }
interface InternalPluginsLike { getPluginById?: (id: string) => { enabled?: boolean; instance?: GlobalSearchLike } | null | undefined }

/** Opens the search with `query`. `false` when Obsidian does not (or no longer) offer the access, the core plugin is switched off, or the
 *  call throws; the caller then says so (for example in a notice). */
export function openGlobalSearch(app: App, query: string): boolean {
  try {
    const internal = (app as unknown as { internalPlugins?: InternalPluginsLike }).internalPlugins;
    const plugin = internal?.getPluginById?.("global-search");
    // Switched off, `instance` stays and `openGlobalSearch` runs without effect (measured in Obsidian 1.15.1: `enabled` false, no view, no message).
    if (plugin?.enabled === false) return false;
    const instance = plugin?.instance;
    if (typeof instance?.openGlobalSearch !== "function") return false;
    instance.openGlobalSearch(query);
    return true;
  } catch {
    return false;
  }
}
