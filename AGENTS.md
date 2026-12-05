# AGENTS.md

Orientierung für KI-Agenten (Claude Code, Codex, …) und Mitwirkende an diesem Repository. Workspace-weite Standards (comply-or-explain): siehe [`../../workspace/_docs/CONVENTIONS.md`](../../workspace/_docs/CONVENTIONS.md) (maintainer-lokal, nicht Teil dieses Repos — ignorieren, falls im Klon nicht vorhanden).

**Profil:** `ts-node` · `obsidian-plugin`.

**Stand 2026-12-05 (Welle 42):** Bauplan Version 1, Aufgaben 1 bis 19, gebaut. 0.1.0 bis 0.2.1 sind veröffentlicht (Tag `0.2.1`); die lesenden CLI-Befehle sind als 0.3.0 release-reif, ungetaggt. `minAppVersion` 1.15.1. Welle 42, Umzug (2026-12-05): der Code liegt im obsidian-kit (`src/apps/pseudonymizer/`), das Plugin vendort ihn; auf diesem Branch noch mit Probe-Pin auf den Kit-Branch (obsidian-kit 0.127.1, code-kit 0.106.1), bis der Kit-Tag steht. `restore` der Plugin-API hat den optionalen Schalter `skipAddressesAndCode` (Entscheidung Johannes 2026-11-20, Vorgabe „überall“, Bereiche wie `core/restore-zones.ts`). Schlüsselbund und WebCrypto sind am iPhone gemessen (2026-11-25), Entscheidung D gefallen (Telefon zeigt Klartext, Spec 5.3); Obsidian Sync mit „Sync all other types“ überträgt `.pseudo` byte-gleich (gemessen, 0.1.2). Live Preview und Prüffenster am echten Telefon sind ungemessen (Task im Cockpit). Stand je Aufgabe, Setzungen und Grenzen stehen als Vermerke im Bauplan „2026-11-18-pseudonymizer-plan-1“ im Coding-Cockpit (`25_Coding/pseudonymizer/` unter _SDD, neben der freigegebenen Design-Spec „2026-11-18-pseudonymizer-design“).

## Project character

**Projekt:** `pseudonymizer` — Obsidian-Plugin (in Bau): ersetzt personenbezogene Daten durch stabile Platzhalter, hält die Zuordnung verschlüsselt und setzt den Klartext beim Anzeigen und Exportieren wieder ein (Arbeitstitel war „Anonymizer“). Design: siehe Cockpit. Autor: Johannes Kaindl.

## Architecture principles

**Der Code liegt im Kit (Welle 42).** Dieses Repo trägt nur Manifest, `src/main.ts` (ruft `mountPseudonymizer`), `styles.css`, Doku, Build, Release und GUI-Smoke. Alle Fachlogik, die Oberfläche, die Texte, das CSS und die Fachtests liegen in obsidian-kit `src/apps/pseudonymizer/` (`tests/apps/pseudonymizer/`); eine Änderung ist ein Kit-Commit mit Tag, danach Pin heben, `sh tools/sync-kit.sh --prune`, `npm run styles`, Gate. Vendorte Dateien nie von Hand editieren.

**PROF-OBS-03/04 — reiner Kern ohne `obsidian`-Import.** `core/` der App ist obsidian-frei; `npm run check:pure` prüft den vendorten Stand.

**Kit-first, Vendoring statt Dependency.** Snapshots unter `src/vendor/kit/` (pure), `src/vendor/kit-obsidian/`, `src/vendor/kit-app/pseudonymizer/` und `tests/vendor/kit/`, je mit Herkunfts-Header und `VENDOR.json`; Pins in `tools/kit-sync.json`. Kryptografie nur über die Kit-Bausteine (`key-ratchet`, `key-envelope`, `recovery-code`), kein `node:crypto`, kein eigenes Verfahren.

```
src/main.ts                        Einstieg: `extends Plugin`, ruft `mountPseudonymizer`
src/vendor/kit-app/pseudonymizer/  die App (aus obsidian-kit): index.ts (Naht am Plugin-Objekt, API v1), css.ts, strings.ts
  core/                            reiner Kern: transform, restore-zones, payload, protocol, api, Modelle (Prüffenster, Geräte, Vergessen)
  obsidian/                        app.ts (Verdrahtung), table-store.ts, setup*, key-actions*, review-modal, reading, copy, live-preview, cli, Ansicht und Einstellungs-Tab
tests/                             Verdrahtungstest (`main.test.ts`, vergleicht auch `styles.css`) und `scaffold.test.ts`; die Fachtests liegen im Kit
scripts/                           check-*, styles.mjs, gui-smoke.ts, shots.ts
tools/kit-sync.json                Pins und Module; `tools/sync-kit.sh` ist der Wrapper aus der Vorlage
```

## Commands

- `npm run styles` — `styles.css` aus `PSEUDONYMIZER_CSS` der vendorten App erzeugen (nach jedem Neu-Vendoring).
- `npm run gate` — lint + typecheck + typecheck:test + typecheck:scripts + test + check:pure + build; Pflicht vor jedem Commit, null Errors und null Warnings.
- `node ../tools/kit-sync/kit-sync.mjs [--check]` — Kit-Vendoring aus `../obsidian-kit` und `../../libs/code-kit`.
- `python3 ../tools/template_drift_check.py 2>&1 | grep -A3 pseudonymizer` — Vorlagen-Drift (Release-Dateien, Wrapper, Konfig).
- `python3 ../tools/bibliothek/gate.py --repo pseudonymizer --liste` — Bibliothek-Gate, Ziel 0 offen.
- `node ../tools/css_baseline/check.mjs styles.css` — CSS-Baseline (sobald `styles.css` Regeln trägt).

## Conventions

- Markdown-Dateien: ein Absatz je Zeile (Johannes' Regel seit 2026-09-19).
- Texte ausschließlich in obsidian-kit `src/apps/pseudonymizer/strings.ts`, EN kanonisch, DE vollständig; `tests/apps/pseudonymizer/strings.test.ts` prüft die Schlüsselmengen. Jeder Befehl trägt ein `icon`.
- CSS-Präfix `pseu-`, nur Theme-Variablen, kein `!important` (UI-STANDARD §3); Quelle ist `css.ts` der App, `styles.css` ist die erzeugte Kopie.
- Keine Lookbehind-RegExp (iOS Safari vor 16.4), kein `require()`, kein Import aus `electron`, `fs` oder Node-Builtins, kein Netz.
- `data.json` trägt nur Einstellungen, nie einen Namen, Wert oder Platzhalter-Klartext. Geräteeigenes liegt in `app.saveLocalStorage` unter Schlüsseln mit Präfix `pseudonymizer-`.
- Kein Klartext in `console`, Fehlermeldungen, Notices über Fehler und Logs.
- Tests, Fixtures und Beispiele enthalten nur erkennbar erfundene Werte (`Max Mustermann`, `max@example.org`, `030 1234567`, `DE89 3704 0044 0532 0130 00`).
- Vendorte Dateien nie von Hand editieren; `eslint.overrides.mjs` klammert `src/vendor/**` aus (das Kit lintet die App).
- Release-Dateien (`.github/workflows/release.yml`, `eslint.config.mjs`, `scripts/check-*.mjs`, `scripts/build-release-assets.mjs`, `scripts/plugin-zip.mjs`, `tools/sync-kit.sh`) sind byte-gleich zur Vorlage im Dach; Änderungen passieren dort.

## Gotchas

- **Obsidians `saveLocalStorage(key, false)` speichert nichts** (gemessen in filename-sanitizer 1.15.1): Ein Gerätewert, der aus sein kann, wird als Text gespeichert (`on`/`off`), nie als Boolean.
- **Der Ordner der Tabelle darf kein Segment mit Punkt am Anfang tragen** (`withFolder`): Obsidian führt versteckte Ordner nicht im Vault-Index, und die Lint-Regel `hardcoded-config-path` verbietet den Namen des Konfigurationsordners im Quelltext.
- **Der Rückweg setzt nie in Attribute (`href`, `src`, `title`, `alt`, `data-*`) und nie in Code ein** (Spec 2, 8.6). Beide Kopierwege (Befehl und Live Preview) setzen nur innerhalb von `restoreZones` (App `core/restore-zones.ts`) ein.
- **Schlüssel ersetzen sperrt andere Geräte über eine Abschlussdatei der alten Kette** (`closed-<Gerät>-<Kette>.pseudo`, Inhalt nur die Markierung, App `core/payload.ts`; das Format von `key-envelope` bleibt unberührt). Sie liegt unter dem gelesenen Höchststand der alten Kette plus `CLOSING_LEAD` = 64 (ein Gerät, das bei Sync-Verzug bis zu 64 Stände weitergedreht hat, öffnet sie noch; darüber nicht, Grenze benannt in den READMEs) und ist kein Gerät (Liste, Befunde, „Gerät entfernen“). `adopt` lehnt einen Code ab, sobald irgendeine Abschlussdatei seiner Kette im Ordner liegt, am Namen erkannt (`key-replaced`). Sie wird vor der neuen Fassung geschrieben (die Marke `replace-pending` davor, nach dem Schreiben zurückgelesen: weicht sie ab, bricht das Ersetzen vor der Abschlussdatei ab) und bei deren Scheitern zurückgenommen; das ersetzende Gerät heilt sich nur mit der Marke und räumt sie weg, sobald keine andere Datei der alten Kette mehr liegt. Ein Gerät, das sie mit seinem Schlüssel öffnet, ist `locked`/`key-replaced`.
- **Kein Tag ohne Freigabe von Johannes.** Die Sicherheits-Reviews nach Spec 11.3 (Kryptografie, Tabelle und Einblendung, je zwei Runden) sind in Welle 36 abgenommen; 0.1.0 bis 0.1.3 sind veröffentlicht. Eine neue Änderung an Kryptografie, Tabelle oder Einblendung braucht vor dem nächsten Tag wieder ein Review.
- **`grep` ist auf diesem Rechner ugrep und respektiert `.gitignore`;** über Repos hinweg `/usr/bin/grep`.

## Context index

- Bevor du am Design weiterarbeitest oder etwas baust: die Design-Spec im Coding-Cockpit (Note „2026-11-18-pseudonymizer-design“ unter _SDD, maintainer-lokal, CORE-META-14), besonders Abschnitt 5 (Entscheidungen) und Abschnitt 2 (Anti-Ziele).
- Bevor du am Design weiterarbeitest: die Recherche zu Kit-Bausteinen und Store-Nachbarn im Coding-Cockpit (Note „2026-11-18-recherche-kit-bausteine-und-store-nachbarn“ unter _SDD, maintainer-lokal, CORE-META-14).

## Memory

- 2026-11-19: Bau-Session (Sonnet, Linie design-pseudonymizer) setzt die Aufgaben 1 und 2 des Bauplans um.

## Abweichungen von der Leitkonvention

Keine bekannt.
