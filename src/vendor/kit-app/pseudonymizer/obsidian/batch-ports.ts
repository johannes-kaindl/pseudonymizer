// vendored from obsidian-kit@0.173.0, src/apps/pseudonymizer/obsidian/batch-ports.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Die Obsidian-Seite des Laufs über viele Notizen: Dateiliste mit Tags und Eigenschaften, Schreib-Ports, Umbenennen mit Link-Nachzug.
import { getAllTags, parseYaml } from "obsidian";
import type { App } from "obsidian";
import { linksFollowMoves } from "../../../kit-obsidian/link-update-setting";
import { strictText } from "../../../kit-obsidian/file-snapshot";
import { obsidianWritePorts } from "../../../kit-obsidian/write-ports";
import type { BatchPorts } from "./batch-run";

export function obsidianBatchPorts(app: App): BatchPorts {
  return {
    files: () => app.vault.getFiles().map((f) => {
      const cache = app.metadataCache.getFileCache(f);
      return { path: f.path, tags: cache === null ? [] : (getAllTags(cache) ?? []), frontmatter: cache?.frontmatter ?? {} };
    }),
    notes: obsidianWritePorts(app),
    isText: async (path) => strictText(await app.vault.adapter.readBinary(path)) !== null,
    exists: (path) => app.vault.adapter.exists(path),
    follow: (path) => { const file = app.vault.getFileByPath(path); return () => file?.path ?? path; },
    rename: async (from, to) => {
      const file = app.vault.getFileByPath(from);
      if (file === null) throw new Error("the note is gone");
      await app.fileManager.renameFile(file, to);
    },
    parseYaml: (yaml) => parseYaml(yaml) as unknown,
    linksFollowMoves: () => linksFollowMoves(app),
  };
}
