// vendored from obsidian-kit@0.164.4, src/apps/pseudonymizer/obsidian/import-ports.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Die Obsidian- und Desktop-Seite des Imports: der Quellordner außerhalb des Vaults (Kit `folder-read-port`, nur lesend, Node erst beim Aufruf) und das Anlegen der Notizen.
import type { App } from "obsidian";
import { createNote } from "../../../kit-obsidian/create-note";
import { createFolderReadPort, desktopRealPath } from "../../../kit-obsidian/folder-read-port";
import { safeFileName } from "../../../kit-obsidian/safe-file-name";
import { PSEUDONYMIZER_PLUGIN_ID } from "../../../kit/pseudonymizer-source";
import type { ImportPorts } from "./import-run";
import { vaultDirname } from "../../../kit/vault-path";
import { noteName } from "../../../kit/rel-path";

export function obsidianImportPorts(app: App): ImportPorts {
  return {
    source: (folder) => createFolderReadPort(folder),
    vaultRoot: () => (app.vault.adapter as { getBasePath?(): string }).getBasePath?.() ?? null,
    realPath: desktopRealPath,
    safeName: (name) => safeFileName(app, name, { caller: PSEUDONYMIZER_PLUGIN_ID }).name,
    async create(path, text) {
      const made = await createNote(app, { folder: vaultDirname(path), name: noteName(path), content: text, caller: PSEUDONYMIZER_PLUGIN_ID, ifExists: "reject" });
      if (!made.ok) throw new Error("the note could not be created");
      // Ein anderer Name als der gesicherte läge außerhalb des Lauf-Schnappschusses: dann gar nicht anlegen.
      if (made.path !== path) {
        await app.fileManager.trashFile(made.file);
        throw new Error("the note could not be created under its name");
      }
    },
    async removeIfEmpty(path) {
      const folder = app.vault.getFolderByPath(path);
      if (folder === null) return;
      const { files, folders } = await app.vault.adapter.list(path);
      // Obsidians `rmdir` ohne `recursive` wirft auch auf einem leeren Ordner; der Papierkorb-Weg folgt der Einstellung des Nutzers.
      if (files.length === 0 && folders.length === 0) await app.fileManager.trashFile(folder);
    },
  };
}
