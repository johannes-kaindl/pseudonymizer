// vendored from obsidian-kit@0.164.4, src/obsidian/code-modals.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Die beiden Fenster rund um einen Wiederherstellungs-Code (code-kit `recovery-code`): anzeigen (auf Wunsch mit Pflicht-Häkchen) und eingeben.
 *
 *  **Sicherheit:** Beide speichern NICHTS, weder den Schlüsselbund noch eine Datei. Kein Code und kein Schlüssel geht in `console`, in eine Notice oder in eine
 *  Fehlermeldung; die Gründe einer Ablehnung nennen nur Zahlen. Der angezeigte Code verschwindet beim Schließen aus dem Dokument. Wer den Code eingibt, bekommt nur den
 *  decodierten Inhalt zurück; festgeschrieben wird er vom Aufrufer, nachdem sich damit etwas öffnen ließ (das Prüfzeichen ist kein MAC, ein gültiger Code einer
 *  fremden Kette besteht es immer). „Kopieren“ legt den Code in die Zwischenablage, wo andere Apps ihn lesen können; der Dialog sagt das.
 *
 *  Texte: Englisch und Deutsch (`strings.lang`), jeder einzeln überschreibbar. Die Vorgaben reden allgemein von „deinen Daten“; wer eine Tabelle o. ä. schützt, sagt es.
 *  Das CSS `RECOVERY_CODE_MODAL_CSS` gehört in die `styles.css` des Konsumenten, dazu `PROMPT_TEXT_CSS` für „eingeben“.
 *
 *  Herkunft (Welle 48, F23): pseudonymizer `obsidian/code-modals.ts`; geändert nur die Klassen (`pseu-` → `okit-`) und die Texte (injizierbar statt `t()`). */
import { ButtonComponent, Modal, Notice, type App } from "obsidian";
import { decodeRecoveryCode, encodeRecoveryCode, type RecoveryCodeContent, type RecoveryCodeDecodeResult } from "../kit/recovery-code";
import { copyToClipboard } from "./clipboard";
import { promptText } from "./prompt-text";

export interface RecoveryCodeStrings {
  cancel: string;
  showTitle: string;
  showIntro: string;
  showLoss: string;
  showGroupLabel: string;
  clipboardHint: string;
  copy: string;
  copied: string;
  copyFailed: string;
  saved: string;
  continueLabel: string;
  done: string;
  unavailable: string;
  enterTitle: string;
  enterMessage: string;
  enterPlaceholder: string;
  enterOk: string;
  errorLength(got: number, expected: number): string;
  errorCharacter(position: number): string;
  errorChecksum: string;
  errorVersion(found: number): string;
}

export const RECOVERY_CODE_STRINGS_EN: RecoveryCodeStrings = {
  cancel: "Cancel",
  showTitle: "Recovery code",
  showIntro: "This code is the key to your data. Whoever has it can read what it protects. Save it in a password manager; every new device needs it once.",
  showLoss: "If every device and every saved code are lost, the protected data cannot be restored.",
  showGroupLabel: "Recovery code",
  clipboardHint: "Copying puts the code on the clipboard, where other apps can read it. Paste it into your password manager, then copy something else.",
  copy: "Copy code",
  copied: "Code copied.",
  copyFailed: "The code could not be copied.",
  saved: "I have saved the code",
  continueLabel: "Continue",
  done: "Done",
  unavailable: "The code cannot be shown.",
  enterTitle: "Enter recovery code",
  enterMessage: "Paste the code from your password manager. Capital letters, hyphens and spaces do not matter. The code is only checked for typing mistakes here; whether it opens your data is found out afterwards.",
  enterPlaceholder: "XXXXX-XXXXX-XXXXX-…",
  enterOk: "Check code",
  errorLength: (got, expected) => `The code has ${got} characters; ${expected} are expected. Check that nothing is missing or doubled.`,
  errorCharacter: (position) => `Character number ${position} cannot be part of a code (hyphens and spaces are not counted).`,
  errorChecksum: "The check symbol does not match, so a character was mistyped. Compare the code with your copy.",
  errorVersion: (found) => `This code has format ${found}, which this version of the plugin does not know. Update the plugin.`,
};

export const RECOVERY_CODE_STRINGS_DE: RecoveryCodeStrings = {
  cancel: "Abbrechen",
  showTitle: "Wiederherstellungs-Code",
  showIntro: "Dieser Code ist der Schlüssel zu deinen Daten. Wer ihn hat, kann lesen, was er schützt. Bewahre ihn in einem Passwortmanager auf; jedes neue Gerät braucht ihn einmal.",
  showLoss: "Gehen alle Geräte und jeder gesicherte Code verloren, lassen sich die geschützten Daten nicht wiederherstellen.",
  showGroupLabel: "Wiederherstellungs-Code",
  clipboardHint: "Kopieren legt den Code in die Zwischenablage, wo andere Apps ihn lesen können. Füge ihn in deinen Passwortmanager ein und kopiere danach etwas anderes.",
  copy: "Code kopieren",
  copied: "Code kopiert.",
  copyFailed: "Der Code konnte nicht kopiert werden.",
  saved: "Ich habe den Code gesichert",
  continueLabel: "Weiter",
  done: "Fertig",
  unavailable: "Der Code kann nicht angezeigt werden.",
  enterTitle: "Wiederherstellungs-Code eingeben",
  enterMessage: "Füge den Code aus deinem Passwortmanager ein. Groß- und Kleinschreibung, Bindestriche und Leerzeichen spielen keine Rolle. Hier wird der Code nur auf Tippfehler geprüft; ob er deine Daten öffnet, zeigt sich erst danach.",
  enterPlaceholder: "XXXXX-XXXXX-XXXXX-…",
  enterOk: "Code prüfen",
  errorLength: (got, expected) => `Der Code hat ${got} Zeichen, erwartet werden ${expected}. Prüfe, ob etwas fehlt oder doppelt ist.`,
  errorCharacter: (position) => `Zeichen Nummer ${position} kann nicht Teil eines Codes sein (Bindestriche und Leerzeichen zählen nicht mit).`,
  errorChecksum: "Das Prüfzeichen stimmt nicht, also wurde ein Zeichen falsch getippt. Vergleiche den Code mit deiner Kopie.",
  errorVersion: (found) => `Dieser Code hat das Format ${found}, das diese Version des Plugins nicht kennt. Aktualisiere das Plugin.`,
};

export type RecoveryCodeStringsOverride = Partial<RecoveryCodeStrings> & { lang?: "en" | "de" };

export function resolveRecoveryCodeStrings(override?: RecoveryCodeStringsOverride): RecoveryCodeStrings {
  const { lang, ...own } = override ?? {};
  return { ...(lang === "de" ? RECOVERY_CODE_STRINGS_DE : RECOVERY_CODE_STRINGS_EN), ...own };
}

/** Warum ein eingegebener Code abgelehnt wird: Länge, Zeichen, Prüfzeichen oder Version. Trägt nie ein Zeichen der Eingabe, nur Zahlen. */
export type CodeInputProblem = Extract<RecoveryCodeDecodeResult, { ok: false }>;
export type CodeInputResult = { ok: true; content: RecoveryCodeContent } | { ok: false; problem: CodeInputProblem };

/** Liest eine getippte oder eingefügte Eingabe; Groß- und Kleinschreibung, Bindestriche und Leerzeichen spielen keine Rolle. */
export function checkRecoveryCodeInput(raw: string): CodeInputResult {
  const r = decodeRecoveryCode(raw);
  if (!r.ok) return { ok: false, problem: r };
  return { ok: true, content: { chainId: r.chainId, stand: r.stand, key: r.key } };
}

function problemText(p: CodeInputProblem, s: RecoveryCodeStrings): string {
  switch (p.reason) {
    case "length": return s.errorLength(p.got, p.expected);
    case "character": return s.errorCharacter(p.at + 1);
    case "checksum": return s.errorChecksum;
    case "version": return s.errorVersion(p.found);
  }
}

/** Fenster „Code eingeben“ (Kit `promptText`). Bleibt bei einem Tippfehler offen und sagt den Grund; so geht die Eingabe nicht verloren und ein falscher Code kommt nie beim
 *  Aufrufer an. Antwort: der decodierte Inhalt oder `null` (Abbrechen, Escape, Klick daneben). */
export async function enterRecoveryCode(app: App, opts: { strings?: RecoveryCodeStringsOverride } = {}): Promise<RecoveryCodeContent | null> {
  const s = resolveRecoveryCodeStrings(opts.strings);
  const raw = await promptText(app, {
    title: s.enterTitle,
    message: s.enterMessage,
    placeholder: s.enterPlaceholder,
    okLabel: s.enterOk,
    cancelLabel: s.cancel,
    validate: (value) => {
      const r = checkRecoveryCodeInput(value);
      return r.ok ? null : problemText(r.problem, s);
    },
  });
  if (raw === null) return null;
  const r = checkRecoveryCodeInput(raw);
  return r.ok ? r.content : null;
}

export interface ShowRecoveryCodeOptions {
  /** `true` (nach dem Einrichten): erst mit gesetztem Kästchen „Ich habe den Code gesichert“ geht „Weiter“. */
  requireConfirmation: boolean;
  strings?: RecoveryCodeStringsOverride;
}

class ShowCodeModal extends Modal {
  private done: ((confirmed: boolean) => void) | null;
  private code: string | null;

  constructor(app: App, code: string, private readonly requireConfirmation: boolean, private readonly s: RecoveryCodeStrings, done: (confirmed: boolean) => void) {
    super(app);
    this.code = code;
    this.done = done;
  }

  onOpen(): void {
    const { contentEl, code, s } = this;
    if (code === null) return;
    this.modalEl.addClass("okit-titled-modal");
    this.titleEl.setText(s.showTitle);
    contentEl.createEl("p", { text: s.showIntro });
    contentEl.createEl("p", { text: s.showLoss });

    // In Gruppen, die am Zeilenende umbrechen; die Bindestriche stehen zwischen den Gruppen, damit eine Auswahl den Code wie kopiert zeigt.
    const box = contentEl.createDiv({ cls: "okit-code", attr: { role: "group", "aria-label": s.showGroupLabel } });
    code.split("-").forEach((group, i) => {
      if (i > 0) box.createSpan({ cls: "okit-code-sep", text: "-", attr: { "aria-hidden": "true" } });
      box.createSpan({ cls: "okit-code-group", text: group });
    });

    const copy = new ButtonComponent(contentEl.createDiv({ cls: "okit-code-actions" }))
      .setButtonText(s.copy)
      .onClick(() => { void copyToClipboard(code, { copiedMessage: s.copied, failedMessage: s.copyFailed }); });
    copy.buttonEl.addClass("okit-code-copy");
    contentEl.createEl("p", { text: s.clipboardHint, cls: "okit-code-hint" });

    const btns = contentEl.createDiv({ cls: "modal-button-container" });
    if (!this.requireConfirmation) {
      new ButtonComponent(btns).setButtonText(s.done).setCta().onClick(() => { this.finish(true); });
      return;
    }
    const row = contentEl.createEl("label", { cls: "okit-code-confirm" });
    const check = row.createEl("input", { attr: { type: "checkbox" } });
    row.createSpan({ text: s.saved });
    // Abbrechen links, Weiter rechts (UI-STANDARD §2); Weiter geht erst mit gesetztem Kästchen.
    new ButtonComponent(btns).setButtonText(s.cancel).onClick(() => { this.finish(false); });
    const next = new ButtonComponent(btns).setButtonText(s.continueLabel).setCta().setDisabled(true);
    next.onClick(() => { if (check.checked) this.finish(true); });
    check.addEventListener("change", () => { next.setDisabled(!check.checked); });
  }

  onClose(): void {
    this.finish(false);
    // Der Code soll nach dem Schließen nicht im Dokument liegen bleiben.
    this.code = null;
    this.contentEl.empty();
  }

  private finish(confirmed: boolean): void {
    if (!this.done) return;
    const cb = this.done;
    this.done = null;
    cb(confirmed);
    this.close();
  }
}

/** Fenster „Code anzeigen“. Antwort: `true`, wenn der Nutzer bestätigt hat („Weiter“ nach gesetztem Kästchen, oder „Fertig“ ohne Pflichtkästchen); `false` bei
 *  Abbrechen, Escape, Klick daneben und wenn sich der Inhalt nicht als Code darstellen lässt (dann öffnet sich nichts und eine Notice sagt es, ohne Schlüsselmaterial). */
export function showRecoveryCode(app: App, content: RecoveryCodeContent, opts: ShowRecoveryCodeOptions): Promise<boolean> {
  const s = resolveRecoveryCodeStrings(opts.strings);
  const encoded = encodeRecoveryCode(content);
  if (!encoded.ok) {
    new Notice(s.unavailable);
    return Promise.resolve(false);
  }
  const code = encoded.code;
  return new Promise((resolve) => {
    new ShowCodeModal(app, code, opts.requireConfirmation, s, resolve).open();
  });
}

/** Gehört in die `styles.css` des Konsumenten — das Kit injiziert kein CSS. Nur Theme-Variablen. */
export const RECOVERY_CODE_MODAL_CSS = `
/* Wiederherstellungs-Code: Gruppen, die am Zeilenende umbrechen. */
.okit-code {
  display: flex;
  flex-wrap: wrap;
  gap: var(--size-2-2) var(--size-4-1);
  margin: var(--size-4-3) 0;
  padding: var(--size-4-3);
  border: 1px solid var(--background-modifier-border);
  border-radius: var(--radius-m);
  background: var(--background-secondary);
  font-family: var(--font-monospace);
  font-size: var(--font-ui-medium);
  user-select: text;
}
.okit-code-sep { color: var(--text-faint); }
.okit-code-actions { margin-bottom: var(--size-4-2); }
.okit-code-hint { color: var(--text-muted); font-size: var(--font-ui-small); }
.okit-code-confirm {
  display: flex;
  align-items: center;
  gap: var(--size-4-2);
  margin: var(--size-4-3) 0;
}
/* Tippfläche am Telefon (UI-STANDARD). */
.is-mobile .okit-code-confirm, .is-mobile .okit-code-copy { min-height: var(--size-4-12); }
`;
