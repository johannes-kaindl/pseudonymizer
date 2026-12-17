// vendored from obsidian-kit@0.159.5, src/obsidian/snapshot-guard.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Obsidians Fenster-Abzug (Welle 48): Obsidian schreibt eine Kopie des sichtbaren Fensters unverschlüsselt nach `<Profil>/snapshots/<Vault>.snapshot`, außerhalb des Vaults. Wer Inhalt zeigt, der dort nicht
// stehen darf (Klarnamen, Geheimnisse), leert ihn mit diesem Baustein in der Kopie, bevor sie die App verlässt. Das Fenster selbst bleibt unverändert.
//
// Gelesen im App-Code und gemessen an Obsidian 1.15.1: geschrieben wird bei `beforeunload` (Beenden, Fenster schließen) und 2000 ms nach dem Fokusverlust, beide Male über
// `window.electron.ipcRenderer.send("startup-snapshot-save", { html, … })`. Ein eigener Zuhörer kommt zu spät: Zuhörer am `window` laufen bei `beforeunload` in der Reihenfolge der Anmeldung,
// auch die der Fangphase, und Obsidians ist älter als jedes Plugin. Darum hängt der Baustein an `send`, der einen Stelle beider Wege.
// Grenze: Ändert Obsidian Kanal oder Datenform, greift der Baustein nicht mehr. Das fällt zur Laufzeit auf: kommt nach einem Fokusverlust in `WARN_AFTER_MS` kein Abzug bei ihm an, obwohl geschützter Inhalt
// offen ist, warnt er einmal je Sitzung (Konsole und Notice); dasselbe, wenn `send` sich nicht ersetzen lässt. `beforeunload` allein deckt die Warnung nicht ab. Ohne Electron (Telefon) gibt es keinen Abzug.
//
// Grenze der Restprüfung nach dem Leeren: Texte mit höchstens 2 Zeichen und Texte, die auch außerhalb der Treffer vorkommen (auch als Teil eines Worts), prüft sie nicht.
//
// Nur Elementinhalt wird geleert, Attribute bleiben (auch die des getroffenen Elements und jedes anderen). `src`, `srcdoc` und `data` von `iframe` und Verwandten entfernt Obsidian selbst (gemessen 1.15.1).
import { Notice } from "obsidian";
import type { Component } from "obsidian";

const CHANNEL = "startup-snapshot-save";
const WARN_AFTER_MS = 3000;

type Send = (channel: string, ...args: unknown[]) => unknown;
interface Ipc { send: Send }

/** Texte und Eingabewerte, die im echten DOM nur in den getroffenen Elementen stehen: taucht einer davon in der Kopie wieder auf, hat das Neu-Einlesen ihn verschoben. */
function onlyProtected(live: ParentNode & Node, selector: string): string[] {
  const inside = new Set<string>();
  let outside = "";
  const walker = (live.ownerDocument ?? (live as Document)).createTreeWalker(live, 4 /* NodeFilter.SHOW_TEXT */);
  for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
    const text = (n as Text).data;
    if ((n as Text).parentElement?.closest(selector)) inside.add(text.trim());
    else outside += `${text}\n`;
  }
  for (const el of Array.from(live.querySelectorAll<HTMLInputElement>("input, textarea"))) {
    if (el.closest(selector)) inside.add(el.value.trim());
  }
  return [...inside].filter((s) => s.length > 2 && !outside.includes(s));
}

/** So steht ein Text in einem Element, dessen Inhalt der Parser nicht entschlüsselt (etwa `xmp`). */
const escaped = (s: string): string => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("\u00a0", "&nbsp;");

/** Leert in `html` jedes Element, das einen der Selektoren trifft. Lässt sich die Kopie nicht lesen, oder steht danach noch Text aus `live` darin, der nur in getroffenen Elementen vorkommt, bleibt nichts von ihr übrig. */
export function redactSnapshot(html: string, selectors: readonly string[], live?: HTMLElement): string {
  try {
    const selector = selectors.join(",");
    const doc = new DOMParser().parseFromString(html, "text/html");
    for (const el of Array.from(doc.querySelectorAll(selector))) el.replaceChildren();
    if (live) {
      const values = Array.from(doc.body.querySelectorAll("input[value]"), (el) => el.getAttribute("value") ?? "");
      const rest = [doc.body.textContent ?? "", ...values].join("\n");
      if (onlyProtected(live, selector).some((s) => rest.includes(s) || rest.includes(escaped(s)))) return "";
    }
    return `<!DOCTYPE html>${doc.documentElement.outerHTML}`;
  } catch {
    return "";
  }
}

export interface SnapshotGuardOptions {
  /** Der Text der Warnung, in der Sprache des Plugins. */
  warning: () => string;
  /** `app.workspace.layoutReady`: davor schreibt Obsidian keinen Abzug. */
  layoutReady: () => boolean;
  win?: Window;
}

/** Aufrufort: `onload`, bevor Inhalt gezeigt wird. Beim Entladen wird `send` zurückgesetzt. */
export function registerSnapshotGuard(component: Pick<Component, "register" | "registerDomEvent">, selectors: readonly string[], opts: SnapshotGuardOptions): void {
  const win = opts.win ?? window;
  const host = win as Window & { electron?: { ipcRenderer?: Ipc }; electronWindow?: { isFocused(): boolean } };
  const ipc = host.electron?.ipcRenderer;
  if (typeof ipc?.send !== "function") return;
  let warned = false;
  const warn = (): void => {
    if (warned) return;
    warned = true;
    console.warn("snapshot-guard: the window snapshot did not pass the guard");
    new Notice(opts.warning(), 0);
  };
  const original = ipc.send;
  let active = true;
  let seen = 0;
  const guarded: Send = (channel, ...args) => {
    const [data, ...rest] = args;
    const html = channel === CHANNEL && active ? (data as { html?: unknown } | null)?.html : undefined;
    if (typeof html === "string") {
      seen += 1;
      args = [{ ...(data as object), html: redactSnapshot(html, selectors, win.document.body) }, ...rest];
    }
    return original.call(ipc, channel, ...args);
  };
  try {
    ipc.send = guarded;
  } catch {
    // nicht beschreibbar: die Prüfung darunter meldet es
  }
  if (ipc.send !== guarded) {
    warn();
    return;
  }
  let timer: number | undefined;
  const cancel = (): void => { if (timer !== undefined) win.clearTimeout(timer); timer = undefined; };
  // Unter diesen Bedingungen lässt Obsidian den Abzug selbst aus (gelesen in 1.16.1); dann fehlt er nicht, weil der Schutz nicht greift.
  const skipped = (): boolean => !opts.layoutReady() || win.document.body.classList.contains("in-progress") || win.document.getElementById("startup-snapshot") !== null;
  component.registerDomEvent(win, "focuschange" as keyof WindowEventMap, () => {
    cancel();
    if (host.electronWindow?.isFocused() !== false) return;
    const before = seen;
    const skippedAtBlur = skipped();
    timer = win.setTimeout(() => {
      if (seen === before && !skippedAtBlur && !skipped() && win.document.querySelector(selectors.join(",")) !== null) warn();
    }, WARN_AFTER_MS);
  });
  // Hat sich inzwischen jemand darübergelegt, bleibt die Kette stehen und reicht nur noch durch.
  component.register(() => {
    active = false;
    cancel();
    if (ipc.send === guarded) ipc.send = original;
  });
}
