// vendored from obsidian-kit@0.164.4, src/apps/pseudonymizer/obsidian/key-actions-ui.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { Notice } from "obsidian";
import type { App } from "obsidian";
import { filterPersons, type ForgetPlan, type PersonOption } from "../core/forget-plan";
import type { EntryKind } from "../../../kit/placeholder-table";
import { t } from "../../../kit/i18n";
import { confirmAction } from "../../../kit-obsidian/confirm";
import { pickItem } from "../../../kit-obsidian/pick-note";
import { showRecoveryCode } from "./code-modals";
import type { KeyActionsUi } from "./key-actions";

/** Personenwahl, Warndialoge und Meldungen von Obsidian für die Abläufe in `forget.ts` und `key-actions.ts`. Der Klartext steht nur in diesen Fenstern, solange sie offen sind. */

const KIND_KEY: Record<EntryKind, string> = {
  person: "modal.lookup.kind.person",
  organisation: "modal.lookup.kind.organisation",
  none: "modal.lookup.kind.none",
};

/** Die Personenwahl als Versprechen: die ID des gewählten Eintrags, `null` heißt Abbrechen. `purposeKey` ist der Textschlüssel für den Satz unter dem Feld („zum Vergessen“, „zum Zusammenführen“). */
export async function pickPerson(app: App, options: readonly PersonOption[], purposeKey = "modal.forget.pick.select"): Promise<string | null> {
  const picked = await pickItem<PersonOption>(app, {
    items: (query) => filterPersons(options, query),
    itemText: (o) => o.label,
    detail: (o) => `${t(KIND_KEY[o.kind])} · ${t("modal.forget.pick.values", o.values.length)}`,
    placeholder: t("modal.forget.pick.placeholder"),
    emptyText: t("modal.forget.pick.empty"),
    instructions: [{ command: "↵", purpose: t(purposeKey) }],
  });
  return picked?.id ?? null;
}

/** Die Zeilen des Warndialogs „Person vergessen“ (Spec 8.3): unumkehrbar, die Werte, Abhängen, Geräte ohne lesbare Fassung, Ausnahmeliste, wann vollständig vergessen ist, Rest des alten Schlüssels. */
export function forgetDialogLines(plan: ForgetPlan): string[] {
  const lines: string[] = [t("modal.forget.irreversible")];
  if (plan.option.values.length > 0) {
    lines.push(t("modal.forget.values"));
    for (const v of plan.option.values) lines.push(t("modal.forget.valueLine", v.placeholder, v.text));
    lines.push(t("modal.forget.detach"));
  }
  if (plan.unreadableDevices.length > 0) lines.push(t("modal.forget.devices", plan.unreadableDevices.join(", ")));
  if (plan.exceptionListed) lines.push(t("modal.forget.exception"));
  lines.push(t("modal.forget.runs"), t("modal.forget.complete"), t("modal.forget.keyLeft"));
  return lines;
}

export function createKeyActionsUi(app: App): KeyActionsUi {
  return {
    choosePerson: (options) => pickPerson(app, options),
    confirmForget: (plan) => confirmAction(app, {
      title: t("modal.forget.title", plan.option.label),
      message: forgetDialogLines(plan),
      confirmLabel: t("modal.forget.confirm"),
      cancelLabel: t("modal.cancel"),
      warning: true,
    }),
    confirmReplaceKey: () => confirmAction(app, {
      title: t("modal.replace.title"),
      message: [t("modal.replace.message"), t("modal.replace.lost"), t("modal.replace.old")],
      confirmLabel: t("modal.replace.confirm"),
      cancelLabel: t("modal.cancel"),
      warning: true,
    }),
    confirmRemoveDevice: (device) => confirmAction(app, {
      title: t("modal.device.title", device.name),
      message: [device.readable ? t("modal.device.readable") : t("modal.device.unreadable"), t("modal.device.noAccess")],
      confirmLabel: t("modal.device.confirm"),
      cancelLabel: t("modal.cancel"),
      warning: true,
    }),
    showCode: (content, requireConfirmation) => showRecoveryCode(app, content, { requireConfirmation }),
    notify: (key, ...args) => { new Notice(t(key, ...args)); },
  };
}
