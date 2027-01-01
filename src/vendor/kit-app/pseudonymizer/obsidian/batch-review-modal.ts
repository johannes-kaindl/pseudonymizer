// vendored from obsidian-kit@0.178.0, src/apps/pseudonymizer/obsidian/batch-review-modal.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Die Gesamtprüfung eines Laufs über viele Notizen (Spec pseudonymisierung-im-stapel §4 Schritt 3): eine Karte je Wert (Kit `review-list`), Zahl der Notizen und Stellen, bis zu drei Kontextzeilen, Besitzer, Mehrfachauswahl.
// Das Fenster schreibt nichts; es liefert die Antworten nach `candidateKey` (oder `null`: Abbrechen), geschrieben wird von `applyDecisions` in EINEM `persist`.
import { ButtonComponent, Modal, Notice, Platform } from "obsidian";
import type { App } from "obsidian";
import { t, tn } from "../../../kit/i18n";
import { buildReviewList, type ReviewCandidate } from "../../../kit-obsidian/review-list";
import type { PlaceholderTable } from "../../../kit/placeholder-table";
import { openCards, type OpenValue } from "../core/batch-scan";
import { alsoOf, answersOf, ownerEntries, ownerOptions, replaceCount, WAYS, type ReviewCard, type Way } from "../core/review-model";
import type { PlaceholderLanguage } from "../core/payload";
import type { Answer } from "../core/transform";
import { KIND_KEY, listStrings, ownerLabel, WAY_KEY } from "./review-modal";

const wayLabel = (w: Way): string => t(w === "keep-here" ? "modal.batch.way.keepHere" : WAY_KEY[w]);
const wayTitle = (w: Way): string => t(w === "keep-here" ? "modal.batch.way.keepHere.title" : `${WAY_KEY[w]}.title`);

class BatchReviewModal extends Modal {
  private done: ((answers: Map<string, Answer> | null) => void) | null;
  private readonly cards: ReviewCard[];
  private readonly values: ReadonlyMap<string, OpenValue>;
  private readonly entries;
  /** Im DOM stehen nur laufende Nummern; der `candidateKey` (er trägt den Klartext) bleibt im Speicher. */
  private readonly selected = new Set<number>();
  private listHost: HTMLElement | null = null;
  private countEl: HTMLElement | null = null;
  private bulk: ButtonComponent[] = [];
  private applyBtn: ButtonComponent | null = null;

  constructor(app: App, open: readonly OpenValue[], table: PlaceholderTable, lang: PlaceholderLanguage, done: (answers: Map<string, Answer> | null) => void) {
    super(app);
    this.done = done;
    this.values = new Map(open.map((o) => [o.key, o]));
    this.cards = openCards(open, table);
    this.entries = ownerEntries(table, lang);
  }

  onOpen(): void {
    const { contentEl, modalEl } = this;
    modalEl.addClass("pseu-review-modal");
    if (Platform.isPhone) modalEl.addClass("pseu-review-full");
    this.titleEl.setText(t("modal.batch.title"));
    contentEl.addClass("pseu-review");
    contentEl.createDiv({ cls: "pseu-review-summary", text: tn("modal.batch.summary", this.cards.length) });

    const bar = contentEl.createDiv({ cls: "pseu-batch-bulk" });
    new ButtonComponent(bar).setButtonText(t("modal.batch.selectAll")).onClick(() => { this.cards.forEach((c, i) => { if (!this.isSuggestion(c)) this.selected.add(i); }); this.draw(); });
    new ButtonComponent(bar).setButtonText(t("modal.batch.selectNone")).onClick(() => { this.selected.clear(); this.draw(); });
    this.countEl = bar.createSpan({ cls: "pseu-review-summary" });
    this.bulk = WAYS.map((w) => new ButtonComponent(bar).setButtonText(wayLabel(w)).onClick(() => {
      for (const i of this.selected) { const card = this.cards[i]; if (card !== undefined) card.way = w; }
      this.draw();
    }));

    this.listHost = contentEl.createDiv({ cls: "pseu-review-scroll" });
    const btns = contentEl.createDiv({ cls: "modal-button-container" });
    new ButtonComponent(btns).setButtonText(t("modal.cancel")).onClick(() => { this.finish(null); });
    this.applyBtn = new ButtonComponent(btns).setCta().onClick(() => { this.finish(answersOf(this.cards)); });
    this.draw();
  }

  onClose(): void {
    this.finish(null);
    this.contentEl.empty();
  }

  private finish(answers: Map<string, Answer> | null): void {
    if (!this.done) return;
    const cb = this.done;
    this.done = null;
    cb(answers);
    this.close();
  }

  private update(): void {
    const n = replaceCount(this.cards);
    this.applyBtn?.setButtonText(n > 0 ? t("modal.batch.nextCount", n) : t("modal.batch.next"));
    this.countEl?.setText(t("modal.batch.selected", this.selected.size));
    for (const b of this.bulk) b.setDisabled(this.selected.size === 0);
  }

  private isSuggestion(card: ReviewCard): boolean { return this.values.get(card.key)?.variant?.only === true; }

  private item(card: ReviewCard, i: number): ReviewCandidate {
    const value = this.values.get(card.key);
    const also = alsoOf(card, this.cards);
    const variant = value?.variant;
    const similar = variant === undefined ? "" : ` · ${t("modal.batch.similar", variant.name)}`;
    return {
      kind: "candidate",
      id: `c${String(i)}`,
      found: card.value,
      type: `${t(KIND_KEY[card.kind])} · ${tn("modal.batch.files", value?.files.length ?? 0)}${similar}`,
      places: value !== undefined && value.contexts.length > 0 ? value.contexts : [{ before: "", hit: card.value, after: "" }],
      placeCount: value?.count ?? 1,
      // Eine reine Variante wird beim Stehenlassen nicht gemerkt, die Beschriftung sagt das.
      ways: WAYS.map((w) => (w === "keep-here" && variant?.only === true ? { id: w, label: t("modal.batch.way.skip"), title: t("modal.batch.way.skip.title") } : { id: w, label: wayLabel(w), title: wayTitle(w) })),
      way: card.way,
      owner: { options: ownerOptions(card, this.entries).map((o) => ({ id: o.id, label: ownerLabel(o) })), value: card.owner },
      // Eine reine Variante hat kein Kästchen: sie wird nie über den Sammelweg angenommen, nur auf ihrer Karte.
      ...(this.isSuggestion(card) ? {} : { selected: this.selected.has(i), selectLabel: t("modal.batch.select") }),
      ...(also.length > 0 ? { also } : {}),
    };
  }

  private draw(): void {
    const host = this.listHost;
    if (host === null) return;
    const top = host.scrollTop;
    host.empty();
    const cardOf = (id: string): ReviewCard | undefined => this.cards[Number(id.slice(1))];
    buildReviewList(host, {
      items: this.cards.map((c, i) => this.item(c, i)),
      strings: listStrings(),
      quotes: { open: t("modal.review.quote.open"), close: t("modal.review.quote.close") },
      onAction: () => undefined,
      onBulk: () => undefined,
      onSelect: (id, on) => {
        if (on) this.selected.add(Number(id.slice(1)));
        else this.selected.delete(Number(id.slice(1)));
        this.update();
      },
      onWay: (id, way) => {
        const card = cardOf(id);
        if (card !== undefined && (WAYS as readonly string[]).includes(way)) { card.way = way as Way; this.update(); }
      },
      onOwner: (id, owner) => { const card = cardOf(id); if (card !== undefined) card.owner = owner; },
      onError: () => { new Notice(t("notice.failed")); },
    });
    host.scrollTop = top;
    this.update();
  }
}

/** Die Antworten je Wert, oder `null` bei Abbruch (Escape, Schließen, Abbrechen). */
export function openBatchReview(app: App, open: readonly OpenValue[], table: PlaceholderTable, lang: PlaceholderLanguage): Promise<Map<string, Answer> | null> {
  return new Promise((resolve) => { new BatchReviewModal(app, open, table, lang, resolve).open(); });
}
