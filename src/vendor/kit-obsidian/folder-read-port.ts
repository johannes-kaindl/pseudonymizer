// vendored from obsidian-kit@0.161.6, src/obsidian/folder-read-port.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Einen Ordner außerhalb des Vaults lesen, ohne ihn verlassen zu können (Welle 47, D21). Nur Desktop. Vorlage: docs-mirror `obsidian/source-fs.ts` `createSourcePort` und `real-paths.ts`.
// Schranken (jede wirft):
//  - Die Wurzel ist absolut; sie darf selbst ein Symlink sein (der Nutzer hat sie gewählt) und wird mit `realpath` aufgelöst.
//  - `rel` ist relativ, ohne `.` und `..`.
//  - **Kein Symlink unterhalb der Wurzel,** an keiner Stelle des Pfads (`lstat` je Abschnitt; docs-mirror prüfte nur die Datei selbst, ein verlinkter Zwischenordner wurde verfolgt).
//  - Der mit `realpath` aufgelöste Pfad liegt unter der Wurzel (zweite Schranke).
//  - `readFile` nimmt nur gewöhnliche Dateien (eine FIFO blockierte sonst) und öffnet mit `O_NOFOLLOW`, `readdir` nur Ordner.
//  - Der offene Griff muss dieselbe Datei sein, die geprüft wurde (`dev` und `ino`): tauscht ein anderer Prozess zwischen Prüfung und Öffnen einen ZWISCHENordner gegen einen Link, wirft `readFile`
//    (Review W47: ohne diesen Vergleich las der Port außerhalb der Wurzel, `O_NOFOLLOW` schützt nur den letzten Abschnitt). Windows ungemessen: wichen `dev`/`ino` dort zwischen `lstat` und `fstat` ab, würfe der Port.
// Benannte Grenzen: `readdir` hat dasselbe Fenster ohne diese Sperre (ein getauschter Ordner zeigte Namen und Größen von außerhalb, keine Inhalte); harte Links sind gewöhnliche Dateien.
import { desktopRequire } from "./desktop-require";

export interface FolderEntry { name: string; kind: "file" | "dir" | "symlink" | "other"; size: number; /** Millisekunden, ganzzahlig. */ mtime: number }

export interface FolderReadPort {
  /** Die Einträge eines Ordners; `""` ist die Wurzel. */
  readdir(rel: string): Promise<FolderEntry[]>;
  readFile(rel: string): Promise<Uint8Array>;
}

/** Das Teilstück von `node:fs`, das der Port braucht. */
export interface Stats { dev: number; ino: number; size: number; mtimeMs: number; isFile(): boolean; isDirectory(): boolean; isSymbolicLink(): boolean }
export interface FsModule {
  realpathSync(path: string): string;
  constants: { O_RDONLY: number; O_NOFOLLOW?: number };
  promises: {
    realpath(path: string): Promise<string>;
    lstat(path: string): Promise<Stats>;
    readdir(path: string): Promise<string[]>;
    open(path: string, flags: number): Promise<{ stat(): Promise<Stats>; readFile(): Promise<Uint8Array>; close(): Promise<void> }>;
  };
}
export interface PathModule { sep: string; join(...parts: string[]): string; relative(from: string, to: string): string; isAbsolute(path: string): boolean }

/** Der aufgelöste Pfad (Symlinks, `/tmp` gegen `/private/tmp`), damit Pfade als Text vergleichbar sind (bei gleicher Unicode-Normalform: `realpath` behält die Schreibweise der Eingabe, NFC und NFD desselben Ordners bleiben verschiedene Texte); geht das nicht (mobil, fehlt, kein Zugriff, leer), bleibt `path`, wie er ist. */
export function desktopRealPath(path: string): string {
  const fs = desktopRequire<FsModule>("fs");
  if (fs === null || path.trim() === "") return path;
  try { return fs.realpathSync(path); } catch { return path; }
}

/** Der geprüfte absolute Pfad zu `rel` unter `root` und die Module dafür, mit allen Schranken aus dem Kopf dieses Moduls. */
async function locateInFolder(root: string, rel: string): Promise<{ fs: FsModule; path: PathModule; full: string; stats: Stats }> {
  const fs = desktopRequire<FsModule>("fs");
  const path = desktopRequire<PathModule>("path");
  if (fs === null || path === null) throw new Error("folder-read-port: reading a folder outside the vault works on desktop only");
  if (root.trim() === "" || !path.isAbsolute(root)) throw new Error(`folder-read-port: the root must be an absolute path: "${root}"`);
  const parts = rel.split(path.sep === "\\" ? /[\\/]/ : "/").filter((part) => part !== "");
  if (path.isAbsolute(rel) || parts.some((part) => part === "." || part === "..")) throw new Error(`folder-read-port: refusing path "${rel}"`);
  const realRoot = await fs.promises.realpath(root);
  let full = realRoot;
  let stats = await fs.promises.lstat(full);
  for (const part of parts) {
    full = path.join(full, part);
    stats = await fs.promises.lstat(full);
    if (stats.isSymbolicLink()) throw new Error(`folder-read-port: refusing symlink "${rel}"`);
  }
  const back = path.relative(realRoot, await fs.promises.realpath(full));
  if (back === ".." || back.startsWith(`..${path.sep}`) || path.isAbsolute(back)) throw new Error(`folder-read-port: refusing path outside the root "${rel}"`);
  return { fs, path, full, stats };
}

export function createFolderReadPort(root: string): FolderReadPort {
  return {
    async readdir(rel) {
      const { fs, path, full, stats } = await locateInFolder(root, rel);
      if (!stats.isDirectory()) throw new Error(`folder-read-port: not a folder "${rel}"`);
      const out: FolderEntry[] = [];
      for (const name of await fs.promises.readdir(full)) {
        const entry = await fs.promises.lstat(path.join(full, name));
        const kind: FolderEntry["kind"] = entry.isSymbolicLink() ? "symlink" : entry.isDirectory() ? "dir" : entry.isFile() ? "file" : "other";
        out.push({ name, kind, size: entry.size, mtime: Math.floor(entry.mtimeMs) });
      }
      return out;
    },
    async readFile(rel) {
      const { fs, full, stats } = await locateInFolder(root, rel);
      if (!stats.isFile()) throw new Error(`folder-read-port: not a file "${rel}"`);
      const handle = await fs.promises.open(full, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
      try {
        const opened = await handle.stat();
        if (opened.dev !== stats.dev || opened.ino !== stats.ino) throw new Error(`folder-read-port: the file changed while opening "${rel}"`);
        return new Uint8Array(await handle.readFile());
      } finally {
        await handle.close();
      }
    },
  };
}
