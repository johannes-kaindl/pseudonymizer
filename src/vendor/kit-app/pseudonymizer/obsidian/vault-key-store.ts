// vendored from obsidian-kit@0.173.0, src/apps/pseudonymizer/obsidian/vault-key-store.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Der Schlüssel dieses Geräts unter einer Kennung je Vault (Kit `secretIdWithin`): Am Telefon lag Obsidians Schlüsselbund in 1.15.1 für alle Vaults zusammen, eine feste Kennung teilten sich zwei Vaults. Auf iOS mit 1.16.2 ist er je Vault getrennt; das Salz deckt beides ab (Belege in `secret-link`).
// Zusagen: Ein Eintrag unter der früheren festen Kennung bleibt lesbar und wird erst abgelöst, wenn ein Schlüssel unter der neuen liegt und zurückgelesen ist. Gelöscht wird dabei nur ein
// überholter Schlüssel der eigenen Kette (älterer Stand oder durch „Schlüssel ersetzen“ abgelöst), nie der eines anderen Vaults: sonst öffnete der alte Schlüssel weiter, was „Vergessen“ entfernt hat.
// Der alte Eintrag fällt erst, wenn das neue Salz in data.json steht; scheitert das, wird das Salz im Speicher zurückgenommen und `settle` holt beides nach.
// Unter der Kennung eines Salzes wird nie der Schlüssel einer fremden Kette überschrieben (kopierter Vault am Telefon): dann entsteht ein neues Salz.
// Fehlt das Salz in data.json wieder (eine ältere Fassung auf einem anderen Gerät hat sie gespeichert), kommt das zur eigenen Kennung gemerkte zurück: sonst läge nach jedem Neustart eine Kopie des Schlüssels mehr im Schlüsselbund.
// Reihenfolge beim Lesen: die zuletzt auf diesem Gerät beschriebene Kennung (ein per Sync getauschtes Salz verliert so keinen Schlüssel), die des Salzes, die frühere feste; ein beschädigter Eintrag verdeckt keinen guten dahinter.
import { ensureVaultSalt, secretIdWithin } from "../../../kit-obsidian/secret-link";
import { createKeyStore, type KeyReadResult, type KeyStore, type KeyWriteResult } from "../../../kit/key-store";
import { bytesToHex } from "../../../kit/bytes-hex";
import { encodeRecoveryCode, type RecoveryCodeContent } from "../../../kit/recovery-code";
import type { SecretStore } from "../../../kit/secrets";
import { KEY_SECRET_ID, KEY_SECRET_PREFIX } from "../core/constants";
import type { DeviceState } from "./device";

export interface VaultKeyStore extends KeyStore {
  /** Legt den Schlüssel, der die Tabelle geöffnet hat, unter die Kennung dieses Vaults. Nur rufen, wenn eine Gerätedatei mit ihm offen ist. */
  settle(): Promise<void>;
}

export interface VaultKeyStorePorts {
  secrets: SecretStore;
  device: Pick<DeviceState, "keyIds" | "setKeyIds" | "keySalt" | "setKeySalt" | "ownChain" | "setOwnChain">;
  /** Das gespeicherte Vault-Salz, `""` ohne. */
  salt(): string;
  /** Setzt das Salz nur im Speicher. */
  setSalt(salt: string): void;
  /** Schreibt data.json; scheitert es, wirft der Aufruf. */
  saveSalt(): Promise<void>;
}

export function createVaultKeyStore(ports: VaultKeyStorePorts): VaultKeyStore {
  const { secrets, device } = ports;
  const at = (id: string): KeyStore => createKeyStore(secrets, id);
  const saltedId = (): string | null => (ports.salt() === "" ? null : secretIdWithin(KEY_SECRET_PREFIX, "key", ports.salt()));
  const readIds = (): string[] => [...new Set([device.keyIds[0], saltedId(), KEY_SECRET_ID].filter((id): id is string => typeof id === "string"))];

  /** Das Speichern eines neuen Salzes, solange es läuft. */
  let pending: Promise<void> | null = null;

  /** Das Salz der eigenen jüngsten Kennung, `""` ohne. Es führt nur dorthin, wo `read` über die gemerkte Kennung ohnehin zuerst nachsieht. */
  const ownSalt = (): string => {
    const salt = device.keySalt;
    return salt !== "" && secretIdWithin(KEY_SECRET_PREFIX, "key", salt) === device.keyIds[0] ? salt : "";
  };

  /** Ein neues (oder das gemerkte eigene) Salz: sofort im Speicher, `pending` endet, wenn es in data.json steht. Scheitert das, gilt wieder `before`. */
  function newSalt(before: string, remembered = ""): string {
    const { salt } = ensureVaultSalt(remembered);
    ports.setSalt(salt);
    const saving: Promise<void> = ports.saveSalt().then(
      () => { if (pending === saving) pending = null; },
      (error: unknown) => {
        if (pending === saving) pending = null;
        if (ports.salt() === salt) ports.setSalt(before);
        throw error;
      },
    );
    saving.catch(() => undefined);
    pending = saving;
    return salt;
  }

  /** Ob unter der Kennung der Schlüssel einer anderen Kette liegt, den dieses Gerät nicht selbst dort abgelegt hat. */
  function occupiedByOther(id: string, content: RecoveryCodeContent): boolean {
    if (device.keyIds.includes(id)) return false;
    const there = at(id).read();
    if (there === null || "error" in there) return false;
    const chain = bytesToHex(there.chainId);
    there.key.fill(0);
    return chain !== bytesToHex(content.chainId) && chain !== device.ownChain;
  }

  /** Die Kennung, unter die `content` gehört. `saved` ist `null`, wenn ihr Salz schon gespeichert ist. */
  const target = (content: RecoveryCodeContent): { id: string; saved: Promise<void> | null } => {
    const current = ports.salt();
    let salt = current === "" ? newSalt(current, ownSalt()) : ensureVaultSalt(current).salt;
    let id = secretIdWithin(KEY_SECRET_PREFIX, "key", salt);
    if (occupiedByOther(id, content)) {
      salt = newSalt(salt);
      id = secretIdWithin(KEY_SECRET_PREFIX, "key", salt);
    }
    return { id, saved: pending };
  };

  function read(): KeyReadResult {
    let damaged: KeyReadResult = null;
    for (const id of readIds()) {
      const r = at(id).read();
      if (r === null) continue;
      if (!("error" in r)) return r;
      damaged = r;
    }
    return damaged;
  }

  /** Löscht in den früheren Einträgen, was der neue Schlüssel überholt hat. Scheitert das, bleibt der Eintrag; `settle` und der nächste Schreibvorgang versuchen es wieder. */
  function retire(keep: string, next: RecoveryCodeContent): void {
    const encoded = encodeRecoveryCode(next);
    if (!encoded.ok) return;
    const chain = bytesToHex(next.chainId);
    for (const id of new Set([...device.keyIds, KEY_SECRET_ID])) {
      if (id === keep) continue;
      try {
        const old = at(id).read();
        if (old === null || "error" in old) continue;
        const oldChain = bytesToHex(old.chainId);
        old.key.fill(0);
        if (secrets.get(id) === encoded.code) continue;
        if ((oldChain === chain && old.stand <= next.stand) || (oldChain !== chain && oldChain === device.ownChain)) {
          secrets.delete(id);
          device.setKeyIds(device.keyIds.filter((other) => other !== id));
        }
      } catch {
        // Ein Schlüsselbund, der hier wirft, nimmt dem gespeicherten neuen Schlüssel nichts.
      }
    }
    device.setOwnChain(chain);
  }

  function writeTo(id: string, content: RecoveryCodeContent, saved: Promise<void> | null): KeyWriteResult {
    const failed = at(id).write(content);
    if (failed !== undefined) return failed;
    device.setKeyIds([id, ...device.keyIds.filter((other) => other !== id)]);
    device.setKeySalt(ports.salt());
    if (saved === null) { retire(id, content); return; }
    // Der Aufrufer leert seinen Schlüssel nach dem Aufruf: für später eine Kopie.
    const later = { chainId: Uint8Array.from(content.chainId), stand: content.stand, key: Uint8Array.from(content.key) };
    void saved.then(() => { retire(id, later); }, () => undefined).finally(() => { later.key.fill(0); });
  }

  return {
    read,
    write(content): KeyWriteResult {
      let next: { id: string; saved: Promise<void> | null };
      try {
        next = target(content);
      } catch {
        return { error: "storage-failed" };
      }
      // Bleibt das Salz ungespeichert, findet `read` den Eintrag trotzdem über die gemerkte Kennung.
      return writeTo(next.id, content, next.saved);
    },
    clear(): void {
      for (const id of [device.keyIds[0], saltedId()]) if (typeof id === "string") at(id).clear();
    },
    async settle(): Promise<void> {
      const probe = read();
      if (probe === null || "error" in probe) return;
      const next = target(probe);
      probe.key.fill(0);
      await next.saved;
      // Nach dem Warten neu lesen: dazwischen kann ein Schlüsselwechsel geschrieben haben.
      const current = read();
      if (current === null || "error" in current) return;
      const encoded = encodeRecoveryCode(current);
      if (encoded.ok && secrets.get(next.id) !== encoded.code) writeTo(next.id, current, null);
      // Was ein früherer Lauf nicht mehr löschen konnte.
      else if (encoded.ok) retire(next.id, current);
      current.key.fill(0);
    },
  };
}
