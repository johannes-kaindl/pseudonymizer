// vendored from obsidian-kit@0.160.0, src/pure/import-ledger.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Das Register gemerkter Importe (Welle 47): was schon importiert wurde, damit eine liegen gebliebene Quelldatei kein zweites Mal hineinkommt. Rein, kein `obsidian`-Import.
//
// Es trägt nur SHA-256-Werte (Inhalt, relativer Quellpfad, Ziel-Pfad), den Zeitpunkt und die Lauf-Kennung, nie einen Namen: die Ablage liegt in den Plugin-Daten im Vault.
// Die Werte sind ungesalzen: wer einen Dateinamen oder Inhalt genau errät, kann ihn bestätigen; lesen lässt er sich nicht.
import { sha256HexUtf8 } from "./sha256";

export interface ImportedEntry {
  /** SHA-256 der Bytes der Quelldatei. */
  content: string;
  /** `ledgerKey` des relativen Quellpfads. */
  path: string;
  /** `ledgerKey` des Pfads der geschriebenen Datei. */
  target: string;
  /** Zeitpunkt des Imports (ms). */
  at: number;
  /** Kennung des Laufs, mit dem er zurückgeholt werden kann. */
  run: string;
}

export type LedgerVerdict = { kind: "new" } | { kind: "known"; at: number; target: string } | { kind: "changed"; at: number; target: string };

/** Der Schlüssel eines Pfads im Register. */
export const ledgerKey = (path: string): string => sha256HexUtf8(path.normalize("NFC"));

const HASH = /^[0-9a-f]{64}$/;
const isHash = (x: unknown): x is string => typeof x === "string" && HASH.test(x);

/** Liest ein gespeichertes Register; was nicht die Form hat, fällt weg. */
export function readImportLedger(raw: unknown): ImportedEntry[] {
  return (Array.isArray(raw) ? raw : []).flatMap((x): ImportedEntry[] => {
    if (typeof x !== "object" || x === null) return [];
    const { content, path, target, at, run } = x as Record<string, unknown>;
    if (!isHash(content) || !isHash(path) || !isHash(target) || typeof at !== "number" || !Number.isFinite(at) || typeof run !== "string") return [];
    return [{ content, path, target, at, run }];
  });
}

/** Bekannter Inhalt geht vor bekanntem Pfad; unter mehreren Treffern gilt der jüngste. `content`: SHA-256 der Bytes, `path`: der relative Pfad im Klartext. */
export function ledgerVerdict(entries: readonly ImportedEntry[], content: string, path: string): LedgerVerdict {
  const latest = (hits: readonly ImportedEntry[]): ImportedEntry | undefined => [...hits].sort((a, b) => b.at - a.at)[0];
  const same = latest(entries.filter((e) => e.content === content));
  if (same !== undefined) return { kind: "known", at: same.at, target: same.target };
  const key = ledgerKey(path);
  const before = latest(entries.filter((e) => e.path === key));
  return before === undefined ? { kind: "new" } : { kind: "changed", at: before.at, target: before.target };
}

/** Ohne die Einträge des Laufs `run`, deren Ziel `gone` trifft (zurückgeholt oder nicht mehr da). */
export const releaseImported = (entries: readonly ImportedEntry[], run: string, gone: (target: string) => boolean): ImportedEntry[] =>
  entries.filter((e) => e.run !== run || !gone(e.target));
