// vendored from obsidian-kit@0.164.4, src/apps/pseudonymizer/core/contact-propose.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Was aus einer Personenkarte des Prüffensters ein Kontakt-Vorschlag wird. Rein: kein `obsidian`-Import.
import { normalizeTableValue } from "../../../kit/placeholder-table";
import { isNameKind, type ReviewCard } from "./review-model";
import type { CnContact } from "../../../kit/calendar-notes-source";

export interface PersonData { name: string; emails: string[]; tels: string[] }

const same = (a: string, b: string): boolean => normalizeTableValue(null, a) === normalizeTableValue(null, b);

/** Name der Karte plus Mail- und Telefonkarten, die ihr gehören (Vorschlag aus der Struktur oder derselbe gewählte Eintrag). Adresse und IBAN bleiben draußen: kein Kommando nimmt sie. */
export function personData(person: ReviewCard, cards: readonly ReviewCard[]): PersonData {
  const out: PersonData = { name: person.value, emails: [], tels: [] };
  for (const card of cards) {
    if (isNameKind(card.kind) || (card.kind !== "mail" && card.kind !== "phone")) continue;
    const mine = card.owner === "suggested"
      ? card.suggestedOwner !== null && same(card.suggestedOwner, person.value)
      : card.owner.startsWith("entry:") && card.owner === person.owner;
    if (mine) (card.kind === "mail" ? out.emails : out.tels).push(card.value);
  }
  return out;
}

/** Kontakte, die derselbe Mensch sein können: Name enthält Name (in einer Richtung) oder eine Mailadresse stimmt. */
export function matchingContacts(person: PersonData, contacts: readonly CnContact[]): CnContact[] {
  const name = person.name.trim().toLowerCase();
  const mails = new Set(person.emails.map((m) => m.toLowerCase()));
  return contacts.filter((c) => {
    const fn = c.data.fn.trim().toLowerCase();
    return (name !== "" && fn !== "" && (fn.includes(name) || name.includes(fn))) || c.data.emails.some((e) => mails.has(e.value.toLowerCase()));
  });
}

export interface Addition { command: "contact.set-email" | "contact.set-phone"; value: string }

/** Werte der Person, die der Kontakt noch nicht trägt. */
export function additionsFor(person: PersonData, contact: CnContact): Addition[] {
  const mails = new Set(contact.data.emails.map((e) => e.value.toLowerCase()));
  const digits = (v: string): string => v.replace(/[^\d+]/g, "");
  const tels = new Set(contact.data.tels.map((e) => digits(e.value)));
  return [
    ...person.emails.filter((v) => !mails.has(v.toLowerCase())).map((value): Addition => ({ command: "contact.set-email", value })),
    ...person.tels.filter((v) => !tels.has(digits(v))).map((value): Addition => ({ command: "contact.set-phone", value })),
  ];
}
