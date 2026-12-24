// vendored from obsidian-kit@0.164.4, src/apps/pseudonymizer/core/constants.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Präfix aller geräteeigenen Schlüssel in `app.saveLocalStorage` (nie `data.json`, Spec 8.2). */
export const DEVICE_KEY_PREFIX = "pseudonymizer-";

/** Name des Eintrags im Schlüsselbund (Spec 8.3). Der Schlüsselbund selbst trennt je Gerät, Profil und Vault; die ID ist die eines Obsidian-Geheimnisses (`[a-z0-9-]`).
 *  Wer `write` des `KeyStore` ruft: nur ein Ablauf, der eine Gerätedatei mit diesem Schlüssel schon geöffnet hat, nie eine eingetippte Eingabe (Kopf von code-kit `key-store`). */
export const KEY_SECRET_ID = "pseudonymizer-key";
/** Vorsatz der Kennung je Vault (`secretIdWithin`); `KEY_SECRET_ID` ist die frühere, für alle Vaults gleiche und wird nur noch gelesen (`obsidian/vault-key-store.ts`). */
export const KEY_SECRET_PREFIX = "pseudonymizer";
