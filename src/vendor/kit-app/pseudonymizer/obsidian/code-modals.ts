// vendored from obsidian-kit@0.160.0, src/apps/pseudonymizer/obsidian/code-modals.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Kit `code-modals` mit dem Wortlaut der Tabelle: die Kit-Vorgabe spricht allgemein von „deinen Daten“.
import type { App } from "obsidian";
import { getLang, t } from "../../../kit/i18n";
import type { RecoveryCodeContent } from "../../../kit/recovery-code";
import * as kit from "../../../kit-obsidian/code-modals";

function strings(): kit.RecoveryCodeStringsOverride {
  return { lang: getLang() === "de" ? "de" : "en", showIntro: t("modal.code.show.intro"), showLoss: t("modal.code.show.loss"), enterMessage: t("modal.code.enter.message") };
}

export function enterRecoveryCode(app: App): Promise<RecoveryCodeContent | null> {
  return kit.enterRecoveryCode(app, { strings: strings() });
}

export function showRecoveryCode(app: App, content: RecoveryCodeContent, opts: { requireConfirmation: boolean }): Promise<boolean> {
  return kit.showRecoveryCode(app, content, { ...opts, strings: strings() });
}
