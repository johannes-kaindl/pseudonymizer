// vendored from code-kit@0.131.1, src/ts/pure/key-store.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** One key of a device in the keychain, kept in the text form of the recovery code (`recovery-code`: chain id, stand and 32
 *  bytes with a check symbol), so a damaged entry is seen when it is read.
 *
 *  Who calls `write`: only a flow that has opened a file with this key first. Never straight from a typed code — the check
 *  symbol is no MAC: a valid code of a foreign chain always passes it, two typing mistakes pass with 1 in 37.
 *
 *  **What it does not do:** the keychain holds the key as the host keeps secrets (on Obsidian: per device and vault, readable
 *  by other plugins of that vault); nothing is encrypted here. The read-back compares with what the store says, which may be
 *  its cache and not the disk.
 *
 *  Origin: obsidian-kit `apps/pseudonymizer/obsidian/key-store.ts` (Welle 48). Two differences: the id is a parameter (there
 *  `pseudonymizer-key`), and a store that answers `undefined` reads as nothing instead of throwing. Pure: the keychain is the
 *  injected {@link SecretStore}; no key and no exception text ever leaves in a result or a log. */
import { decodeRecoveryCode, encodeRecoveryCode, type RecoveryCodeContent } from "./recovery-code";
import type { SecretStore } from "./secrets";

/** The key content, `null` (nothing stored) or `corrupt` (something is there but is no valid code, or the store threw). */
export type KeyReadResult = RecoveryCodeContent | null | { error: "corrupt" };
/** Nothing on success. The value carries neither key material nor the text of an exception. */
export type KeyWriteResult = void | { error: "storage-failed" };

export interface KeyStore {
  /** Reads and checks the stored key; never a key from a value that misses the check symbol or the format. */
  read(): KeyReadResult;
  /** Stores the key and reads it back. Never throws; a store that fails or does not hold the value, and content that cannot be
   *  encoded, are `storage-failed` — the previous entry then stays as far as the store promises that. */
  write(content: RecoveryCodeContent): KeyWriteResult;
  /** Deletes the entry. Throws when the store throws: a deletion must not fail quietly. */
  clear(): void;
}

/** `id`: the name of the secret; Obsidian takes only `[a-z0-9-]` (`secretIdFor` builds such a name). */
export function createKeyStore(secrets: SecretStore, id: string): KeyStore {
  return {
    read(): KeyReadResult {
      let raw: string | null;
      try {
        raw = secrets.get(id);
      } catch {
        return { error: "corrupt" };
      }
      if (!raw) return null;
      const decoded = decodeRecoveryCode(raw);
      if (!decoded.ok) return { error: "corrupt" };
      return { chainId: decoded.chainId, stand: decoded.stand, key: decoded.key };
    },
    write(content: RecoveryCodeContent): KeyWriteResult {
      const encoded = encodeRecoveryCode(content);
      if (!encoded.ok) return { error: "storage-failed" };
      try {
        secrets.set(id, encoded.code);
        // A store that drops the value without a word must never count as saved.
        if (secrets.get(id) !== encoded.code) return { error: "storage-failed" };
      } catch {
        return { error: "storage-failed" };
      }
    },
    clear(): void {
      secrets.delete(id);
    },
  };
}
