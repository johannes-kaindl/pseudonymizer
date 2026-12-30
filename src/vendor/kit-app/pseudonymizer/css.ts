// vendored from obsidian-kit@0.173.0, src/apps/pseudonymizer/css.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Pseudonymizer — das CSS des Plugins (Welle 42, aus pseudonymizer@0.2.1 `styles.css` gehoben): die eigenen Regeln zwischen den Kit-Konstanten der Bausteine, die Ansicht, Fenster und Einstellungs-Tab zeichnen.
// Das Kit injiziert kein CSS: das Plugin kopiert `PSEUDONYMIZER_CSS` mit Kopf in seine `styles.css`; der Verdrahtungstest des Plugins vergleicht beide. Die Reihenfolge entspricht der bisherigen `styles.css` (Kaskade).
// Nur Theme-Variablen, Präfix `pseu-` (UI-STANDARD §3).
import { MODAL_TITLE_CSS } from "../../kit-obsidian/confirm";
import { FIELD_DIFF_CSS } from "../../kit-obsidian/field-diff-modal";
import { ACTION_NOTICE_CSS } from "../../kit-obsidian/action-notice";
import { HUB_CSS } from "../../kit-obsidian/hub";
import { LINE_LIST_CSS } from "../../kit-obsidian/line-list-setting";
import { NAMED_LIST_SETTINGS_CSS } from "../../kit-obsidian/named-list-settings";
import { PLAN_CARD_CSS } from "../../kit-obsidian/plan-card";
import { SNAPSHOT_BROWSER_CSS } from "../../kit-obsidian/snapshot-browser";
import { PROMPT_TEXT_CSS } from "../../kit-obsidian/prompt-text";
import { RECOVERY_CODE_MODAL_CSS } from "../../kit-obsidian/code-modals";
import { REDLINE_CSS } from "../../kit-obsidian/redline";
import { REVIEW_LIST_CSS } from "../../kit-obsidian/review-list";
import { SEGMENTED_CONTROL_CSS } from "../../kit-obsidian/segmented-control";
import { SETTINGS_OVERVIEW_CSS } from "../../kit-obsidian/settings-overview";
import { SETTING_STATUS_CSS } from "../../kit-obsidian/setting-status";
import { VERSION_LIST_CSS } from "../../kit-obsidian/version-list";
import { STATUS_INDICATOR_CSS } from "../../kit-obsidian/status-indicator";
import { SNAPSHOT_PRIVATE_CSS } from "../../kit-obsidian/snapshot-private";
import { TEXT_SWAP_CSS } from "../../kit-obsidian/text-swap";
import { TEXT_SWAP_EDITOR_CSS } from "../../kit-obsidian/text-swap-editor";
import { SETTING_BODY_HOST_CSS } from "../../kit-obsidian/setting-body-host";
import { COLLAPSIBLE_CSS } from "../../kit-obsidian/collapsible";
import { ENDPOINT_LIST_CSS } from "../../kit-obsidian/endpoint-list";
import { REQUEST_SECTION_CSS } from "../../kit-obsidian/request-section";

const OWN_0 = `/* Pseudonymizer — nur Theme-Variablen, Präfix pseu-. */`;

const OWN_1 = `/* Eintrag in der Statusleiste: ein echter Knopf (Tastatur, Fokus), Text UND Symbol. */
.pseu-status-btn {
  display: inline-flex; align-items: center; gap: var(--size-2-2);
  margin: 0; padding: 0 var(--size-2-2); height: auto;
  border: 0; border-radius: var(--radius-s); box-shadow: none;
  background: transparent; color: inherit; font: inherit; cursor: var(--cursor);
}
.pseu-status-btn:hover { background: var(--background-modifier-hover); }
.pseu-status-btn:focus-visible { outline: 2px solid var(--interactive-accent); outline-offset: -2px; }
.pseu-status-icon { display: inline-flex; align-items: center; }
.pseu-status-icon svg { width: 14px; height: 14px; }
/* Gedrückt unterscheidet sich im Symbol und im Text, nicht nur durch die Fläche. */
.pseu-status-btn[aria-pressed="true"] { color: var(--text-normal); }

/* Ansicht: Zustandszeile oben, darunter Leerzustand. */
.pseu-panel { padding: var(--size-4-2); display: flex; flex-direction: column; gap: var(--size-4-3); }
.pseu-empty {
  display: flex; flex-direction: column; gap: var(--size-4-2); align-items: flex-start;
  color: var(--text-muted);
}
.pseu-empty-actions { display: flex; flex-wrap: wrap; gap: var(--size-4-2); }
/* Tippfläche mindestens 44 px am Telefon (UI-STANDARD). */
.is-mobile .pseu-empty-actions button { min-height: var(--size-4-12); }

.pseu-note {
  color: var(--text-muted);
  font-size: var(--font-ui-small);
}
.pseu-warning {
  color: var(--text-warning);
  font-size: var(--font-ui-small);
}

/* Wiederherstellungs-Code: Gruppen, die am Zeilenende umbrechen. */

/* Einrichten-Fenster und Reiter „Geräte und Schlüssel“. */
.pseu-field-label { margin-bottom: var(--size-2-1); font-weight: var(--font-semibold); }
.pseu-devices, .pseu-devices-stray { margin: 0; padding: 0; list-style: none; }
.pseu-devices-stray { padding-inline-start: var(--size-4-3); overflow-wrap: anywhere; }
.pseu-device {
  display: flex; flex-direction: column; gap: var(--size-2-1);
  padding: var(--size-4-2) 0;
  border-bottom: 1px solid var(--background-modifier-border);
}
.pseu-device-name { font-weight: var(--font-semibold); overflow-wrap: anywhere; }
.pseu-device-own, .pseu-device-meta { color: var(--text-muted); font-size: var(--font-ui-small); }
.pseu-devices-panel { display: flex; flex-direction: column; gap: var(--size-4-2); }
.pseu-devices-panel h4 { margin: var(--size-4-3) 0 0; }
.pseu-devices-key { display: flex; flex-direction: column; gap: var(--size-2-1); }
.pseu-devices-actions { display: flex; flex-wrap: wrap; gap: var(--size-4-2); }
.pseu-device-remove { align-self: flex-start; }
/* Tippfläche mindestens 44 px am Telefon (UI-STANDARD). */
.is-mobile .pseu-devices-actions button, .is-mobile .pseu-device-remove { min-height: var(--size-4-12); }

/* Reiter Aktionen: Knöpfe brechen um, die Zeilen der Läufe auch (schmale Seitenleiste); Tippfläche am Telefon (UI-STANDARD). */
.pseu-actions-buttons { display: flex; flex-wrap: wrap; gap: var(--size-4-2); }
.pseu-actions .setting-item { flex-wrap: wrap; gap: var(--size-4-2); }
.is-mobile .pseu-actions button { min-height: var(--size-4-12); }

/* Reiter Personen und Ausnahmen: Listen-Zeile vertikal (Name, Art und Zahl, aufgeklappt die Werte), Status und Zustand immer auch als Text. */
.pseu-persons-panel, .pseu-exceptions-panel { display: flex; flex-direction: column; gap: var(--size-4-2); }
.pseu-search { width: 100%; box-sizing: border-box; }
.pseu-persons-list { display: flex; flex-direction: column; gap: var(--size-4-2); }
.pseu-persons, .pseu-forms, .pseu-exceptions { margin: 0; padding: 0; list-style: none; }
.pseu-person { border-bottom: 1px solid var(--background-modifier-border); }
.pseu-person-head {
  display: flex; flex-direction: column; align-items: flex-start; gap: var(--size-2-1);
  width: 100%; height: auto; margin: 0; padding: var(--size-4-2) 0;
  border: 0; border-radius: 0; box-shadow: none; background: transparent; color: var(--text-normal);
  text-align: start; cursor: var(--cursor);
}
.pseu-person-head:hover { background: var(--background-modifier-hover); }
.pseu-person-head:focus-visible { outline: 2px solid var(--interactive-accent); outline-offset: -2px; }
.pseu-person-label { font-weight: var(--font-semibold); overflow-wrap: anywhere; }
/* Der aufgeklappte Eintrag trägt einen Pfeil im Text der Zeile, nicht nur eine Farbe. */
.pseu-person.is-open .pseu-person-label::before { content: "\\25BE\\00a0"; }
.pseu-person:not(.is-open) .pseu-person-label::before { content: "\\25B8\\00a0"; }
.pseu-person-meta { color: var(--text-muted); font-size: var(--font-ui-small); }
.pseu-person-detail { display: flex; flex-direction: column; gap: var(--size-4-2); padding: 0 0 var(--size-4-3) var(--size-4-3); }
.pseu-form {
  display: flex; flex-direction: column; gap: var(--size-2-1);
  padding: var(--size-2-3) 0;
  border-bottom: 1px solid var(--background-modifier-border);
}
.pseu-form-main { display: flex; flex-wrap: wrap; gap: var(--size-4-2); align-items: baseline; }
.pseu-form-field { color: var(--text-muted); font-size: var(--font-ui-small); }
.pseu-form-text { overflow-wrap: anywhere; }
.pseu-form-placeholder { font-family: var(--font-monospace); color: var(--text-muted); font-size: var(--font-ui-small); overflow-wrap: anywhere; }
.pseu-form-detach { align-self: flex-start; }
.pseu-person-actions, .pseu-exceptions-actions { display: flex; flex-wrap: wrap; gap: var(--size-4-2); }
.pseu-exception {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--size-4-2);
  padding: var(--size-4-2) 0;
  border-bottom: 1px solid var(--background-modifier-border);
}
.pseu-exception-text { overflow-wrap: anywhere; }
/* Tippfläche mindestens 44 px am Telefon (UI-STANDARD). */
.is-mobile .pseu-person-head, .is-mobile .pseu-person-actions button, .is-mobile .pseu-form-detach,
.is-mobile .pseu-exception-remove, .is-mobile .pseu-exception-add, .is-mobile .pseu-search { min-height: var(--size-4-12); }

/* Personenwahl beim Vergessen: Bezeichnung und, kleiner darunter, Art und Zahl der Werte. */

/* Platzhalter nachschlagen: Status als Symbol und Text, Platzhalter und Werte brechen um statt abzuschneiden. */
.pseu-lookup-status { display: flex; align-items: center; gap: var(--size-4-2); margin-bottom: var(--size-4-3); font-weight: var(--font-semibold); }
.pseu-lookup-status-icon { display: inline-flex; }
.pseu-lookup-rows { margin: 0 0 var(--size-4-3); }
.pseu-lookup-rows dt { color: var(--text-muted); font-size: var(--font-ui-small); }
.pseu-lookup-rows dd { margin: 0 0 var(--size-4-2); overflow-wrap: anywhere; }
.pseu-lookup-placeholder, .pseu-lookup-form-placeholder { font-family: var(--font-monospace); }
.pseu-lookup-forms { margin: 0; padding-inline-start: var(--size-4-5); overflow-wrap: anywhere; }`;

const OWN_2 = `/* Kit: text-swap (obsidian-kit 0.106.0) */
/* Eingeblendete Stelle in der Lesesicht: die Art steht in der Linie (gepunktet = Klartext, gestrichelt = nicht lesbar, doppelt = vergessen), nicht in der Farbe. */`;

const OWN_3 = `/* Kit: text-swap-editor (obsidian-kit 0.106.0) */
/* Eingeblendete Stelle in Live Preview: dieselbe Kennzeichnung wie in der Lesesicht (gepunktet = Klartext, gestrichelt = nicht lesbar, doppelt = vergessen). */`;

const OWN_4 = `/* Prüffenster für neue Fundstellen (Spec 8.5): Kopfzeile, Karten (Kit review-list), Text zum Markieren. Die Art steht in der Form (Rahmen, Unterstreichung), nicht in der Farbe. */
.modal.pseu-review-modal { width: min(var(--size-4-18) * 8, 100%); }
.pseu-review { display: flex; flex-direction: column; gap: var(--size-4-3); min-height: 0; }
.pseu-review-head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--size-4-2); }
.pseu-review-summary { color: var(--text-muted); font-size: var(--font-ui-small); }
.pseu-review-summary + .pseu-review-scroll { margin-top: var(--size-4-3); }
.pseu-review-known-list { flex: 1 0 100%; margin: 0; padding-inline-start: var(--size-4-5); color: var(--text-muted); font-size: var(--font-ui-small); overflow-wrap: anywhere; }
.pseu-review-scroll { display: flex; flex-direction: column; gap: var(--size-4-3); max-height: 60vh; overflow-y: auto; }
.pseu-review-contact { align-self: flex-start; min-height: calc(var(--size-4-10) + var(--size-4-1)); }
.pseu-review-toggle { align-self: flex-start; min-height: calc(var(--size-4-10) + var(--size-4-1)); }
.pseu-review-textview { display: flex; flex-direction: column; gap: var(--size-4-2); }
.pseu-review-part { color: var(--text-muted); font-size: var(--font-ui-smaller); }
.pseu-review-text {
  padding: var(--size-4-2); white-space: pre-wrap; overflow-wrap: anywhere; user-select: text;
  border: 1px solid var(--background-modifier-border); border-radius: var(--radius-m); background: var(--background-secondary);
}
.pseu-review-open { background: transparent; color: var(--text-normal); font-weight: var(--font-semibold); border: 1px solid currentcolor; border-radius: var(--radius-s); }
.pseu-review-known { border-bottom: 1px dotted currentcolor; }
.pseu-review-mark { display: flex; flex-wrap: wrap; align-items: center; gap: var(--size-4-2); }
.pseu-review-mark-label { display: flex; flex-wrap: wrap; align-items: center; gap: var(--size-4-2); }
.pseu-review-mark-kind, .pseu-review-mark-add { min-height: calc(var(--size-4-10) + var(--size-4-1)); }
/* Am Telefon füllt das Fenster den Bildschirm; die Liste nimmt den Platz zwischen Kopf und Knöpfen. Titel und Kreuz beginnen unter Uhr und Dynamic Island (am iPhone 2026-12-25 gemessen: Rand 62 px, das Kreuz lag bei 12 bis 56 px). */
.is-phone .modal.pseu-review-modal.pseu-review-full { width: 100%; max-width: 100%; height: 100%; max-height: 100%; border-radius: 0; padding-top: var(--safe-area-inset-top, 0px); }
.is-phone .modal.pseu-review-modal.pseu-review-full .modal-header-button, .is-phone .modal.pseu-review-modal.pseu-review-full .modal-close-button { top: calc(var(--safe-area-inset-top, 0px) + var(--size-4-3)); inset-inline-end: max(var(--page-side-padding, var(--size-4-4)), var(--safe-area-inset-right, 0px), var(--safe-area-inset-left, 0px)); }
.is-phone .pseu-review-modal.pseu-review-full .pseu-review { height: 100%; }
.is-phone .pseu-review-modal.pseu-review-full .pseu-review-scroll { flex: 1 1 auto; max-height: none; }`;

const OWN_5 = `/* Lauf über Ordner oder Vault: Leiste der Mehrfachauswahl und Unterschied-Ansicht. */
.pseu-batch-bulk { display: flex; flex-wrap: wrap; align-items: center; gap: var(--size-4-2); }
.pseu-batch-diff {
  max-height: 60vh; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text;
  padding: var(--size-4-2); border: 1px solid var(--background-modifier-border); border-radius: var(--radius-m);
}
/* Tippfläche mindestens 44 px am Telefon (UI-STANDARD). */
.is-mobile .pseu-batch-bulk button { min-height: var(--size-4-12); }
/* In der Vorschau steht „Änderungen ansehen“ am Telefon immer in eigener Zeile, nicht je nach Pfadlänge daneben oder darunter. */
.is-mobile .pseu-review-modal .okit-plan-row > .okit-plan-bar { flex: 1 1 100%; margin: 0; }
.is-mobile .pseu-review-modal .okit-plan-row > .okit-plan-bar button { min-height: var(--size-4-12); }`;

/** Nur die eigenen Regeln, ohne die Kit-Konstanten (Tests prüfen daran). */
export const PSEUDONYMIZER_OWN_CSS = [OWN_0, OWN_1, OWN_2, OWN_3, OWN_4, OWN_5].join("\n\n");

export const PSEUDONYMIZER_CSS = [MODAL_TITLE_CSS.trim(), OWN_0, SEGMENTED_CONTROL_CSS.trim(), HUB_CSS.trim(), STATUS_INDICATOR_CSS.trim(), OWN_1, PROMPT_TEXT_CSS.trim(), RECOVERY_CODE_MODAL_CSS.trim(), OWN_2, TEXT_SWAP_CSS.trim(), OWN_3, TEXT_SWAP_EDITOR_CSS.trim(), REVIEW_LIST_CSS.trim(), REDLINE_CSS.trim(), FIELD_DIFF_CSS.trim(), OWN_4, OWN_5, PLAN_CARD_CSS.trim(), SNAPSHOT_BROWSER_CSS.trim(), VERSION_LIST_CSS.trim(), ACTION_NOTICE_CSS.trim(), LINE_LIST_CSS.trim(), NAMED_LIST_SETTINGS_CSS.trim(), SETTING_BODY_HOST_CSS.trim(), SETTINGS_OVERVIEW_CSS.trim(), SETTING_STATUS_CSS.trim(), SNAPSHOT_PRIVATE_CSS.trim(), COLLAPSIBLE_CSS.trim(), ENDPOINT_LIST_CSS.trim(), REQUEST_SECTION_CSS.trim()].join("\n\n") + "\n";
