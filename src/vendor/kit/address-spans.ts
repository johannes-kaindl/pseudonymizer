// vendored from obsidian-kit@0.172.0, src/pure/address-spans.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Wo ein Zeichen in einem Markdown-Text zu einer Adresse, einem HTML-Attribut oder einem Stylesheet gehören kann. Alles andere ist sicher sichtbarer Text, in jedem Programm, das den Text anzeigt. Rein.
//
// Aufgezählt ist das Harmlose, nicht das Gefährliche: Markdown-Leser und Browser sehen Tags, Code, Leerzeilen und Links verschieden.
// Jede Stelle, die etwas öffnen kann, muss deshalb eine der kurzen, geschlossenen Formen haben, die alle gleich lesen. Hat sie keine, gehört der ganze Rest des Texts dazu. Eine Leerzeile beendet nur `{` mitten im Text, sonst nichts.
//
// Öffner und ihre harmlosen Formen:
// - `<` vor einem Buchstaben: bis zum nächsten `>` in derselben Zeile steht kein `=` und kein Anführungszeichen (`<b>`, `Map<string, number>`, `<max@example.org>`), oder das Tag steht ganz in einer Zeile, jeder
//   Wert für sich geschlossen (`<span style="color: red">`). Ein `>` auf der nächsten Zeile kann ein Zitatzeichen sein. Ein Attribut hat erst hinter einem `=` einen Wert, davor ist auch ein offenes Tag
//   harmlos. `<style>` und `<script>` haben keine harmlose Form. Kommentare und `<!…>` öffnen kein Attribut; ein Tag darin ist selbst ein Öffner.
// - `{`: bis zum nächsten `}` steht kein `=` und kein Anführungszeichen (`{{date}}`), oder die Klammer steht ganz in einer Zeile, jeder Wert für sich geschlossen (`{#id width=300}`): Pandoc und kramdown lesen
//   darin Attribute, TeX Adressen. Offen reicht sie bis zur nächsten Leerzeile, wenn sie sicher mitten im Text steht: direkt hinter einem Buchstaben oder Ähnlichem ({@link TEXT_BEFORE}) oder hinter einem Wort in derselben
//   Zeile ({@link DECIDES}). Sonst kann dort ein Block beginnen, und sie reicht bis zum Ende, ebenso als Vorlage (`{{`, `{%`), in kramdown (`{:`) und überall hinter einem TeX-Befehl.
// - `](`: das Ziel ohne Leerraum, Anführungszeichen, `<`, `>`, `&…;`, `\` und Backtick, Klammern nur als Paar, dahinter vielleicht ein Titel in Anführungszeichen, dann `)`.
//   Ein Ziel mit `mailto:` bleibt ganz frei.
// - `]:`: ein einfaches Wort (`[^1]: Siehe`), sonst die ganze Zeile, auch die nächste, denn Pandoc und kramdown lesen Leerzeichen als Teil der Adresse. Mit `<` davor gibt es keine harmlose Form.
// - `//`, `http:`, `ftp:`, ein Rechnername, `&…;` und `\`: bis zum nächsten Leerraum. In den Eigenschaften und in einem Dataview-Feld (`cover:: …`) gehört der ganze Wert dazu, denn dort ist er EIN Text.
//
// Was in einem Zaun steht, zählt nur dann nicht als Öffner, wenn ihn jeder Leser gleich sieht ({@link sureFences}). Manche Leser kennen aber keine: kramdown ohne GFM keine aus Backticks, MultiMarkdown in pandoc keine aus Tilden. Deshalb
// zählen Tags und Vorlagen auch dort, und ein Link oder Attribut, das im Zaun offen bleibt, hält den Text direkt dahinter bis zur nächsten Leerzeile fest.
// Code in einer Zeile zählt immer.
// Gemessen an Zufallstexten mit Obsidian, markdown-it, marked, pandoc (`markdown`, `gfm`, `commonmark_x`, `markdown_mmd`, `markdown_phpextra`, `markdown_strict`) und kramdown. Andere Programme, die Notizen verarbeiten, sind nicht gemeint.
// Keine harmlose Form überspringt einen anderen Öffner: Gesucht wird in ihr weiter, und außer in `<…>` selbst enthält ihr Wert kein `<`, kein `>` und keinen Backtick.
// Linear: jeder Öffner wird einmal angesehen, die Suchen dahinter laufen nur vorwärts.

/** Ein Bereich `[start, end)`. */
interface Span { start: number; end: number }

const OPENER = /<\/?[a-z]|\{|::|\][:(]|\/\/|(?:https?|ftp):|&(?:#|[a-z][a-z\d]*;)|\\|[\p{L}\p{N}_.-]+/giu;
/** Ein Tag in einer Zeile, jeder Wert geschlossen. Die Namen der Attribute sind streng: `<img ="x src="…">` lesen Browser anders, als es aussieht. */
const TAG = /<\/?[a-z][\w:-]*(?:[ \t]+[a-z_:][\w:.-]*(?:[ \t]*=[ \t]*(?:"[^"<>`\r\n]*"|'[^'<>`\r\n]*'|[^\s"'=<>`]+))?)*[ \t]*\/?>/iy;
/** Eine geschweifte Klammer mit Attributen in einer Zeile, jeder Wert geschlossen und ohne weitere Klammer. */
const BRACES = /\{:?[ \t]*(?:[^\s"'=<>`{}\\&]+(?:[ \t]*=[ \t]*(?:"[^"<>`{}\\\r\n]*"|'[^'<>`{}\\\r\n]*'|[^\s"'=<>`{}\\&]+))?(?:[ \t]+(?=[^ \t])|(?=\})))*\}/y;
/** Hinter `{`: Vorlagen und kramdown, die lesen über Leerzeilen. */
const REACHING = /[{%<:]/;
const NO_CLOSED_FORM = /<\/?(?:style|script)(?![^\s/>])/iy;
/** Ein Ziel ohne Leerraum, Klammern höchstens einmal geschachtelt und geschlossen, dahinter vielleicht ein Titel. `&` nur, wo es kein Zeichen umschreibt. */
const TARGET = /\]\((?:[^\s()<>\\&"'`]|&(?!#|[a-z][a-z\d]*;)|\((?:[^\s()<>\\&"'`]|&(?!#|[a-z][a-z\d]*;))*\))*(?:[ \t]+"[^"()<>\\&`\r\n]*")?\)/iy;
/** Bis zur Adresse einer Definition, die auch auf der nächsten Zeile stehen kann. */
const TO_DEFINITION = /[ \t]*(?:\r?\n[ \t>]*)?/y;
/** Ein Wort hinter `]:`, das keine Adresse ist. Sonst gehört die ganze Zeile dazu: pandoc und kramdown lesen auch Leerzeichen als Teil der Adresse. */
const PLAIN_WORD = /[\p{L}\p{N}*_]+[,;.!?]?(?=[ \t\r\n]|$)/uy;
/** Was in einer Zeile entscheiden kann, ob ein `{` dahinter mitten im Text steht. Dafür spricht nur ein Wort aus mindestens zwei Buchstaben mit Leerzeichen dahinter (Gruppe 2; ein Listenzeichen endet mit Punkt
 *  oder Klammer). Ein Zaun, `:::` und das Kürzel einer Fußnote, in dem Wörter stehen können, sprechen dagegen: Dahinter kann ein Block beginnen. */
const DECIDES = /(\p{L}+)(?=([:,]? )?)|\[\^|`{3}|~{3}|:{3}|\{|[\r\n]/gu;
/** Direkt vor einem `{`: Dahinter beginnt kein Block. */
const TEXT_BEFORE = /[\p{L}\p{N}`"'„“‚‘([\]=/$*_]/u;
/** Eine Folge aus Zeichen eines Rechnernamens, die einer sein kann: `www.…`, `h.example`, `1.2.3.4`. */
const HOST = /www\.|\.(?:\p{L}{2,}|xn--[\w-]+)(?![\p{L}\p{N}_-])|^\d+(?:\.\d+){3}$/iu;
/** Blöcke, die über Leerzeilen gehen: Dahinter ist unsicher, ob ein Zaun einer ist. */
const LONG_BLOCK = /<(?:pre|textarea|script|style|[!?])|\$\$|%%/i;
/** Der Kopf mit den Eigenschaften. Im Zweifel mehr: Er hält nur zusätzlich fest. */
const HEAD = /^\uFEFF?---[ \t]*\r?\n[\s\S]*?\n---[ \t]*(?=\r?\n|$)/;

const matchEnd = (re: RegExp, text: string, at: number): number | null => { re.lastIndex = at; return re.test(text) ? re.lastIndex : null; };

/** Sucht `re` ab einer Stelle, die nur wächst, und merkt sich den letzten Fund. */
function forward(re: RegExp, text: string): (from: number) => number {
  let found = -1;
  return (from) => {
    if (found < from) { re.lastIndex = from; found = re.exec(text)?.index ?? text.length; }
    return found;
  };
}

/** Die Zäune, die jeder Leser als solche sieht: ganz links (also in keiner Liste und keinem Zitat), hinter einer Leerzeile, geschlossen, ohne weitere Zaunzeile darin und ohne `{` in der ersten Zeile (`{=html}` ist für Pandoc rohes HTML), seit der letzten Leerzeile kein `<`, das einen HTML-Block beginnen kann, und nirgends davor ein Block,
 *  der über Leerzeilen geht. */
export function sureFences(text: string, fences: readonly Span[]): Span[] {
  const first = text.search(LONG_BLOCK), limit = first < 0 ? text.length : first;
  let at = 0, line = 0, html = false, inText = false;
  return fences.filter((f) => {
    for (; at < f.start; at++) {
      const c = text.charAt(at);
      if (c === "\n") {
        if (text.charAt(at + 1) === "\n") html = false;
        line = at + 1;
        inText = false;
      } else if (c === "<" && !html && !inText) {
        const before = text.slice(line, at);
        // Mitten im Satz beginnt kein HTML-Block, hinter einem Listen- oder Fußnotenzeichen schon.
        inText = /\p{L}{2,}[ \t]/u.test(before) && !before.includes("]:");
        html = !inText;
      }
    }
    if (html || f.start > limit || !(f.start === 0 || /\n\r?\n$/.test(text.slice(Math.max(0, f.start - 3), f.start)))) return false;
    const marks = text.slice(f.start, f.end).split("\n").map((line, i, all) => ({ mark: /^[ \t>]*(`{3,}|~{3,})/.exec(line)?.[1], line, last: i === all.length - 1 })).filter((l) => l.mark !== undefined);
    const [open, close] = marks;
    if (marks.length !== 2 || open === undefined || close === undefined) return false;
    return !open.line.includes("{") && close.last && close.line.trimEnd() === close.mark && open.line.startsWith(open.mark ?? "\n") && (close.mark ?? "").startsWith(open.mark ?? "\n");
  });
}

/** Aufsteigend und ohne Überlappung. `fences`: die Zäune im Text, aufsteigend.
 *  @example addressSpans('<a title="x">y</a>', []) // [{ start: 2, end: 12 }] */
export function addressSpans(text: string, fences: readonly Span[]): Span[] {
  const found: Span[] = [];
  const sure = sureFences(text, fences);
  const nextStop = forward(/["'=>\r\n]/g, text), nextBrace = forward(/["'=}]/g, text), nextLine = forward(/[\r\n]/g, text), nextValue = forward(/=/g, text), nextBlank = forward(/[ \t\r\n\f]/g, text), nameEnd = forward(/[\s/]/g, text);
  const head = HEAD.exec(text)?.[0].length ?? 0;
  /** Die nächste Eigenschaft im Kopf: eine Zeile ganz links mit Doppelpunkt. */
  const nextKey = forward(/[\r\n](?=[^\s#-][^\r\n:]*:)/g, text);
  /** Bis hier reicht der Wert eines Dataview-Felds. */
  let field = 0;
  /** Der nächste Absatz: hier enden Attribute in geschweiften Klammern, auch die offenen. */
  const nextParagraph = forward(/\n\r?\n/g, text);
  const definitionLine = forward(/[\r\n]/g, text);
  const definitionEnd = (from: number): number | null => {
    const at = matchEnd(TO_DEFINITION, text, from) ?? from;
    return /[<>]/.test(text.charAt(at)) ? null : matchEnd(PLAIN_WORD, text, at) ?? definitionLine(at);
  };
  /** Steht `{` sicher mitten in einer Textzeile? Sonst kann es am Anfang eines Blocks stehen, und seine Attribute reichen über Leerzeilen. */
  let lineEnd = -1, inText = false;
  const midLine = (i: number): boolean => {
    if (i > lineEnd) {
      // Gesucht wird nur ab dem Ende der zuletzt gelesenen Zeile, sonst liefe jede Zeile bis zum Anfang des Texts zurück.
      const from = Math.max(lineEnd, 0), before = text.slice(from, i);
      DECIDES.lastIndex = from + Math.max(before.lastIndexOf("\n"), before.lastIndexOf("\r")) + 1;
      let first = DECIDES.exec(text);
      while (first?.[1] !== undefined && (first[1].length < 2 || first[2] === undefined)) first = DECIDES.exec(text);
      inText = first !== null && (first[1] !== undefined || (first[0] === "{" && TEXT_BEFORE.test(text.charAt(first.index - 1))));
      lineEnd = nextLine(i);
    }
    return inText;
  };
  /** Das Ende einer harmlosen Klammer, `null`, wenn sie keine ist. `i`: Dahinter kommt im ganzen Text kein Wert mehr, sie öffnet nichts. */
  const bracesEnd = (i: number): number | null => {
    const stop = nextBrace(i);
    return stop === text.length ? i : text.charAt(stop) === "}" ? stop + 1 : matchEnd(BRACES, text, i);
  };
  /** Ab hier gehört alles dazu. */
  let rest = text.length, k = 0, tex = false;
  const open = new RegExp(OPENER);
  for (let m = open.exec(text); m !== null && m.index < rest; m = open.exec(text)) {
    const i = m.index, what = m[0];
    while ((sure[k]?.end ?? Infinity) <= i) k++;
    const fence = sure[k];
    // Auch im Zaun zählt, was ein Leser ohne solche Zäune über Leerzeilen hinweg liest: Tags, Vorlagen, kramdown.
    if (fence !== undefined && fence.start <= i && !what.startsWith("<") && !(what === "{" && REACHING.test(text.charAt(i + 1)))) {
      // Einen Link oder Attribute, die im Zaun offen bleiben, liest er bis zur nächsten Leerzeile, auch hinter dem Zaun.
      const closed = what === "](" ? matchEnd(TARGET, text, i) : what === "{" ? bracesEnd(i) : i;
      if (closed === null || closed > fence.end) found.push({ start: fence.end, end: Math.max(fence.end, nextParagraph(fence.end)) });
      open.lastIndex = i + (what === "\\" ? 1 : what.length);
      continue;
    }
    let start = i, end: number;
    if (what.startsWith("<")) {
      // Der Name des Tags gehört nicht dazu, `<max@example.org>` bleibt also frei.
      const stop = nextStop(i), never = matchEnd(NO_CLOSED_FORM, text, i) !== null, closed = never ? null : matchEnd(TAG, text, i);
      open.lastIndex = i + 1;
      if (!never && text.charAt(stop) === ">") end = stop;
      else if (closed !== null) end = closed - 1;
      else { rest = Math.min(rest, never ? i : nextValue(i)); continue; }
      start = Math.min(end, nameEnd(i + what.length));
    } else if (what === "::") {
      field = nextLine(i);
      continue;
    } else if (what === "{") {
      const closed = bracesEnd(i);
      open.lastIndex = i + 1;
      if (closed === i) continue;
      if (closed !== null) end = closed - 1;
      // Vorlagen, kramdown und TeX lesen über Leerzeilen hinweg.
      else if (tex || REACHING.test(text.charAt(i + 1)) || !midLine(i)) { rest = Math.min(rest, i); break; }
      else end = nextParagraph(Math.max(i, head));
      start = i + 1;
    } else if (what === "](" || what === "]:") {
      // `[[Notiz]]: …` ist keine Definition.
      if (what === "]:" && text.charAt(i - 1) === "]" && text.charAt(i - 2) !== "\\") continue;
      const closed = what === "](" ? matchEnd(TARGET, text, i) : definitionEnd(i + 2);
      start = i + 2;
      if (closed === null) { rest = Math.min(rest, start); break; }
      open.lastIndex = start;
      // Eine Mail-Adresse als Ziel lädt nichts, sie bleibt frei.
      if (what === "](" && text.startsWith("mailto:", start)) continue;
      end = closed;
    } else {
      tex ||= what === "\\" && /[a-z]/i.test(text.charAt(i + 1));
      // Vor und hinter `@` steht eine Mail-Adresse, die bleibt frei.
      if (/^[\p{L}\p{N}_.-]/u.test(what) && !what.endsWith(":") && (!HOST.test(what) || text.charAt(i - 1) === "@" || text.charAt(open.lastIndex) === "@")) continue;
      end = i < head ? Math.min(nextKey(i), head) : i < field ? field : nextBlank(i);
    }
    if (start < end) found.push({ start, end });
  }
  if (rest < text.length) found.push({ start: rest, end: text.length });
  const out: Span[] = [];
  for (const s of found.sort((a, b) => a.start - b.start)) {
    const last = out[out.length - 1];
    if (last !== undefined && s.start <= last.end) last.end = Math.max(last.end, s.end);
    else out.push(s);
  }
  return out;
}
