# Pseudonymizer

> [🇬🇧 English](README.md) · 🇩🇪 Deutsch

**Ersetzt personenbezogene Daten in deinen Notizen durch stabile Platzhalter, hält die Zuordnung verschlüsselt in deinem Vault und zeigt beim Lesen den Klartext.**

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](LICENSE) [![Docs: CC BY-SA 4.0](https://img.shields.io/badge/docs-CC%20BY--SA%204.0-lightgrey.svg)](LICENSE-DOCS) ![Platform](https://img.shields.io/badge/platform-Obsidian%201.16.2%2B%20%C2%B7%20Desktop%20%26%20Mobil-7c3aed)

<p align="center"><img src="https://raw.githubusercontent.com/johannes-kaindl/pseudonymizer/main/docs/images/hero-clip.webp" width="800" alt="Eine Notiz namens Surprise party, zweimal gezeigt. Der Befehl „Pseudonymize this note“ findet den Namen Alex Sample, das Prüffenster bietet „Replace“ an. Danach steht oben in der Quellansicht Person_6rjt2rwy7w, unten in der Lesesicht weiterhin Alex Sample (Oberfläche englisch)."></p>

<p align="center"><i>Diese Notiz pseudonymisieren</i> findet einen Namen, du bestätigst ihn, und in der Datei steht ein Platzhalter. Oben die Datei in der Quellansicht, unten die Lesesicht. Die Pausen sind zum Lesen geschnitten.</p>

Agenten mit Dateizugriff, Sync-Dienste, Git-Remotes und Backups sehen deine Notizen als gewöhnliche Dateien. Pseudonymizer ersetzt Namen, Adressen, Telefonnummern und ähnliche Werte in diesen Dateien durch Platzhalter, damit diese Leser Platzhalter und eine verschlüsselte Tabelle sehen statt der Personen. In Obsidian selbst kommt der Klartext beim Lesen zurück.

Das ist Pseudonymisierung, keine Anonymisierung. Das Plugin behauptet nicht, zu anonymisieren, und es ist keine Rechtsberatung.

## Features

- **Stabile Platzhalter** — dieselbe Person trägt überall denselben Platzhalter, Agenten erkennen also weiter, wer wer ist, ohne den Namen zu kennen. Die Daten einer Person (Mail-Adresse, Telefonnummer, Adresse, IBAN) tragen die Kennung dieser Person erst, nachdem du bestätigt hast, dass sie ihr gehören. Die eine Ausnahme sind IBAN und Steuer-ID in einem Signaturblock, wo solche Nummern ohne Rückfrage ersetzt werden (siehe Kennnummern): Sie gehen an die Person, deren Name dort steht, wenn die Tabelle den Namen kennt.
- **Verschlüsselte Zuordnung im Vault** — die Tabelle liegt in einem Ordner deines Vaults, eine Datei je Gerät; zwei Geräte überschreiben sich so nie, und ein Sync-Konflikt kann keine Zuordnung verlieren. Der Schlüssel liegt im Schlüsselbund von Obsidian und nie in einer Datei.
- **Klartext beim Lesen** — Lesesicht und Live Preview zeigen statt des Platzhalters den Klartext, und die Datei selbst ändert sich dabei nie. Ein Schalter je Gerät blendet ihn aus. Der Quelltextmodus zeigt Platzhalter.
- **Prüffenster** — neue Fundstellen entscheidest du, bevor etwas geschrieben wird: ersetzen, hier lassen oder immer lassen. Ausgenommen sind Kennnummern, wenn du sie ohne Rückfrage ersetzen lässt (siehe Kennnummern).
- **Vorhandene Notizen** — eine Auswahl oder eine ganze Notiz samt ihren Text-Eigenschaften pseudonymisieren.
- **Personen und Ausnahmen** — die Tabelle durchsuchen, zwei Einträge zusammenführen, einen falsch zugeordneten Wert abhängen, Texte auf eine Ausnahmeliste setzen.
- **Vergessen** — eine Person lässt sich endgültig vergessen; die Grenzen stehen unten und im Dialog.
- **Plugin-API** — andere Plugins können Text vor dem Versenden pseudonymisieren und danach zurücksetzen.

## Voraussetzungen

- **Obsidian 1.16.2+**, Desktop und Mobil.
- Die Tabelle ist eine Datei mit eigener Endung (`.pseudo`) in deinem Vault, und dein Sync muss Dateien dieses Typs übertragen, sonst sehen deine anderen Geräte die Tabelle nicht. **Mit Obsidian Sync schaltest du auf jedem Gerät unter Einstellungen → Sync im Abschnitt *Selective sync* den Schalter *Sync all other types* (alle anderen Dateitypen) ein** und startest Obsidian neu: Laut Obsidians Hilfe überträgt Sync neben Notizen ab Werk nur Bilder, Audio, Videos und PDFs, und die Einstellung wird nicht zwischen Geräten synchronisiert. Einmal gemessen mit Obsidian Sync vom Mac zum iPhone: Eine `.pseudo`-Datei war nach sechs Tagen nicht am Telefon angekommen, ihr Ordner schon (die Einstellungen der selektiven Synchronisierung wurden nicht gelesen). Erneut gemessen mit eingeschalteter Einstellung an beiden Geräten (Obsidian 1.15.1, Mac und iPhone): Die `.pseudo`-Datei kam byte-gleich am Telefon an (gleiche Länge und SHA-256). Das Plugin kann deinen Sync nicht prüfen und sagt das beim Einrichten.
- Das Plugin selbst schickt deinen Text nur dann über das Netz, wenn du die Modell-Prüfung einschaltest (ab Werk aus). Sie sendet dann Text, Text-Eigenschaften und Dateinamen der Notizen und Importdateien mit Platzhaltern an ein Sprachmodell auf diesem Rechner und lehnt dafür jede andere Adresse ab. Was das Plugin nicht ersetzt hat, etwa noch unbekannte Namen oder Werte, die du behalten hast, steht darin im Klartext, denn das Modell soll finden, was noch fehlt. Leitet ein lokaler Dienst selbst weiter, kann das Plugin das nicht erkennen (Ollama-Modelle mit der Endung `cloud` werden abgelehnt). Solange die Einstellungen des Plugins offen sind, auch bei ausgeschalteter Prüfung, und während einer Prüfung kann das Plugin außerdem den benutzten Endpunkt direkt nach der Art des Servers und den geladenen Modellen fragen. Dieser Endpunkt kann auf einem anderen Rechner liegen. Die Anfrage enthält keinen Notiztext, aber den Modellnamen und den API-Schlüssel, soweit sie beim Endpunkt eingetragen sind; leitet der Server sie weiter, geht der Schlüssel mit. Endpunkt und Modell kommen vom LLM Endpoint Manager, der dafür die dort eingerichteten Server ansprechen kann.
- Speicherst du aus dem Prüffenster einen Kontakt, gehen seine Werte im Klartext über `calendar-notes` an deinen Adressbuch-Anbieter und, wenn du das Adressbuch dort nicht pseudonymisierst, auch in eine Kontakt-Notiz in deinem Vault.

## Installation

Das Plugin lässt sich auf drei Wegen installieren.

### Über die Community-Plugins in Obsidian

Empfohlen: **Einstellungen → Community-Plugins → Durchsuchen**, nach *Pseudonymizer* suchen, **Installieren**, **Aktivieren**.

### Von Hand

`main.js`, `manifest.json` und `styles.css` aus dem [neuesten Release](https://github.com/johannes-kaindl/pseudonymizer/releases/latest) laden, in den Ordner `pseudonymizer` im Plugin-Ordner deines Vaults (`<vault>/.obsidian/plugins/`) kopieren und das Plugin unter **Einstellungen → Community-Plugins** aktivieren.

### Mit BRAT

`johannes-kaindl/pseudonymizer` im Plugin BRAT als Beta-Plugin hinzufügen.

## Verwendung

Alles Folgende ist ein Befehl in der Befehlspalette, außer wo der Text einen Knopf, einen Reiter oder eine Einstellung nennt. Jeder Befehl trägt ein Symbol und ist deshalb auch am Telefon erreichbar, außer *Dateien aus einem Ordner importieren* (nur am Desktop). Die Beispiele in dieser README nutzen nur erfundene Werte (`Max Mustermann`, `max@example.org`).

**Einrichten.** *Einrichten* erzeugt einen neuen Schlüssel und die erste Gerätedatei in dem Ordner, den du in den Einstellungen gewählt hast. Die Sprache der Platzhalter wählst du einmal für den ganzen Vault (sie nennen ein Feld in dieser Sprache, etwa `Person_k3x9m2ab7q_Telefon` auf Deutsch und `Person_k3x9m2ab7q_Phone` auf Englisch). Dann zeigt das Plugin einmal den **Wiederherstellungs-Code**. Sichere ihn in einem Passwortmanager; das Einrichten geht erst weiter, nachdem du bestätigt hast, dass du ihn gesichert hast. Liegen im Ordner schon Gerätedateien, verweist das Plugin auf *Wiederherstellungs-Code eingeben*, statt neu einzurichten.

**Ein weiteres Gerät.** Das Gerät findet Gerätedateien, aber keinen Schlüssel und meldet *Gesperrt*. *Wiederherstellungs-Code eingeben* nimmt den Code (aus dem Passwortmanager einfügen), prüft das Prüfzeichen gegen Tippfehler, öffnet die Tabelle und schreibt die eigene Datei dieses Geräts. *Wiederherstellungs-Code anzeigen* zeigt den Code auf jedem entsperrten Gerät noch einmal. Ein neues Profil, eine neue Vault-ID oder ein neues Gerät heißt: Code einmal eingeben.

**Klartext zeigen.** *Klartext zeigen umschalten* (und am Desktop der Eintrag in der Statusleiste) schaltet die Anzeige je Gerät um; der Stand wird nicht synchronisiert. Der Klartext erscheint in Lesesicht und Live Preview mit gepunkteter Unterstreichung, und der Tooltip nennt den Platzhalter. Liegt in Live Preview der Cursor oder die Auswahl auf einem Platzhalter, siehst du den Platzhalter.

<img src="https://raw.githubusercontent.com/johannes-kaindl/pseudonymizer/main/docs/images/hero.png" width="820" alt="Dieselbe Notiz zweimal: links die Datei im Quelltext mit Platzhaltern, rechts die Lesesicht mit eingeblendetem Klartext">

**Kopieren.** Vorgabe: Kopieren aus der Lesesicht liefert Platzhalter, auch dort, wo Klartext angezeigt wird. In den Einstellungen dreht *Kopieren liefert → Was ich sehe* das um. *Mit Klartext kopieren* gibt den Klartext heraus; steht *Kopieren liefert* auf *Was ich sehe*, kommt der Befehl *Mit Platzhaltern kopieren* dazu. Im Editor kopieren beide die Auswahl, ohne Auswahl die ganze Notiz; in der Lesesicht immer die ganze Notiz. Klartext geht nur hinaus, wenn dieses Gerät jeden Platzhalter des Textes lesen kann; sonst wird nichts kopiert, und eine Meldung nennt die Platzhalter. Vergessene Platzhalter bleiben Platzhalter. Klartext ist für den Fließtext gedacht: In Link- und Bildzielen (außer `mailto:`), nackten URLs, Kommentaren, Mathe, Wikilink-Zielen und Code (in Backticks oder einem Block mit Zaun) bleiben Platzhalter in der Regel stehen, und die Meldung zählt sie. Der Text nach `|` in einem Wikilink wird Klartext. **Das erfasst nicht jeden Fall, lies den kopierten Text also, bevor du ihn in ein anderes Programm einfügst.**

**Pseudonymisieren.** *Auswahl pseudonymisieren* fragt, was die Auswahl ist und wem sie gehört. *Diese Notiz pseudonymisieren* geht durch den Text und die Text-Eigenschaften. Gibt es neue Funde, öffnet sich das Prüffenster: eine Karte je neuem Wert mit *Ersetzen*, *Hier lassen* (nur in dieser Notiz, wird gemerkt) und *Immer lassen* (Ausnahmeliste), dazu *Gehört zu* (eine vorhandene Person, eine neue oder niemand) und ein Weg, weitere Stellen von Hand zu markieren. Werte, die die Tabelle schon kennt, werden dabei ohne Karte mit ersetzt. Abbrechen und Esc schreiben nichts, weder in die Notiz noch in die Tabelle. Gibt es keine neuen Funde, öffnet sich kein Fenster, und die bekannten Werte werden sofort ersetzt; für eine Stelle, die das Plugin nicht gefunden hat, nimm *Auswahl pseudonymisieren*. Die Notiz wird in einem Schritt geschrieben, und nur, wenn sie sich inzwischen nicht geändert hat. Das Plugin legt keinen Schnappschuss an, weil er im Klartext herumläge; der Weg zurück ist Obsidians Rückgängig und der Dateiverlauf. Eine Notiz, die von mailstone kommt, fasst der Befehl nicht an; dafür gibt es in mailstone den Befehl „Mail-Notiz aus dem Original neu aufbauen“.

<img src="https://raw.githubusercontent.com/johannes-kaindl/pseudonymizer/main/docs/images/review.png" width="600" alt="Das Prüffenster: zwei neue Fundstellen, je mit den Wegen Ersetzen, Hier lassen und Immer lassen und der Wahl, wem der Wert gehört (Oberfläche englisch)">

**Personen und Geräte.** *Personen und Geräte öffnen* hat vier Reiter. *Personen* sucht über jede Form eines Wertes, zeigt Werte und Formen eines Eintrags, führt zwei Einträge zusammen (beide Kennungen lösen weiter auf; diese Version trennt sie nicht wieder), hängt einen Wert ab und startet das Vergessen. *Ausnahmen* ist die Liste der Texte, die das Plugin stehen lässt, wenn es selbst nach Namen und Werten sucht; *Auswahl pseudonymisieren* fragt diese Liste nicht ab, denn dort wählst du den Text aus. *Geräte und Schlüssel* zeigt den Stand je Gerät, den Stand des gesicherten Wiederherstellungs-Codes und was nach einem Vergessen noch fehlt. *Aktionen* startet Läufe über einen Ordner oder den ganzen Vault und am Desktop Importe und listet die letzten Läufe. *Suchen mit Klarnamen* öffnet Obsidians Suche mit allen Platzhaltern eines Eintrags; der Suchindex selbst bleibt frei von Klartext. *Platzhalter nachschlagen* zeigt, für wen ein Platzhalter steht.

<img src="https://raw.githubusercontent.com/johannes-kaindl/pseudonymizer/main/docs/images/persons.png" width="600" alt="Der Reiter Personen mit einem geöffneten Eintrag: Name, Mailadresse und Telefonnummer, je mit Platzhalter und Knopf zum Abhängen (Oberfläche englisch)">

<img src="https://raw.githubusercontent.com/johannes-kaindl/pseudonymizer/main/docs/images/devices.png" width="600" alt="Der Reiter Geräte und Schlüssel: dieses Gerät und ein zweites, beide gelesen, mit dem gesicherten Code und den Knöpfen für Schlüssel und Vergessen (Oberfläche englisch)">

**Person vergessen.** *Person vergessen* fragt nach Bestätigung und listet die Werte, die unlesbar werden, damit du einen Wert, der jemand anderem gehört, vorher abhängen kannst. Dann markiert dieses Gerät die Kennungen des Eintrags als vergessen, entfernt die Werte aus seiner Fassung, dreht den Schlüssel einen Schritt weiter und schreibt seine Gerätedatei neu. Jedes andere Gerät zieht beim nächsten Lesen nach. Wann eine Person vollständig vergessen ist, steht unten.

**Schlüssel ersetzen und Gerät entfernen.** *Schlüssel ersetzen* erzeugt einen neuen zufälligen Schlüssel und schreibt die Fassung dieses Geräts darunter neu; jedes andere Gerät ist gesperrt, bis du dort den neuen Wiederherstellungs-Code eingibst. Das ist die Antwort auf ein verlorenes Gerät, denn Entfernen nimmt einem Gerät den Zugriff nicht weg. *Gerät entfernen*, ein Knopf am anderen Gerät im Reiter *Geräte und Schlüssel*, nimmt ein Gerät aus der Liste, das nie mehr nachzieht, nachdem alles Lesbare aus seiner Datei übernommen ist; lässt sich die Datei nicht mehr lesen, ist verloren, was nur dieses Gerät kannte, und der Dialog sagt es.

**Für andere Plugins.** Das Plugin bietet eine Plugin-API v1 (`status`, `transform`, `restore`, `containsPlaceholder`) unter `app.plugins.plugins.pseudonymizer.api`. `transform` kehrt erst zurück, wenn neue Zuordnungen geschrieben sind; es ist alles oder nichts und deterministisch. `restore` ist synchron und meldet Platzhalter, die es nicht auflösen kann (`unknown`), getrennt von vergessenen (`forgotten`); ein Verbraucher, der etwas hinausgibt, behandelt ein nicht leeres `unknown` wie „gesperrt“. Ein `forget` gibt es in Version 1 nicht. Der Vertrag ist die Datei `pseudonymizer-source` in `obsidian-kit`. Ohne Schalter setzt `restore` den Klartext überall zurück, auch in Link-Zielen, Bild-URLs, HTML-Attributen und Code; wohin der Text danach geht, verantwortet das aufrufende Plugin. Mit dem optionalen Feld `skipAddressesAndCode: true` setzt es nur dort zurück, wo `transform` ersetzen würde, in denselben Bereichen wie die eigenen Flächen des Plugins (Lesesicht, Live Preview, die Kopier-Befehle): Platzhalter in Link- und Bildzielen, nackten URLs (auch in HTML-Attributen wie `href`), Code, Kommentaren, Mathe, Einbettungen, Tags und Wikilink-Zielen bleiben stehen (der Alias nach `|` wird zurückgesetzt; das erfasst nicht jeden Fall, wer den Text hinausgibt, prüft ihn also selbst), das Ziel von `mailto:` wird zurückgesetzt, und im Frontmatter wird jeder Eigenschaftswert einzeln geprüft. Stehen gebliebene Platzhalter zählen weder in `unknown` noch in `forgotten`.

**Ein ganzer Ordner oder der Vault.** *Ordner pseudonymisieren* und *Ganzen Vault pseudonymisieren* oder der Reiter **Aktionen** der Ansicht *Personen und Geräte* starten einen Lauf: Du prüfst alle neuen Funde einmal, siehst eine Vorschau und schreibst dann. Der Lauf wird versiegelt gesichert und lässt sich danach mit *Lauf zurückholen* rückgängig machen, aber **nur, bis eine Person vergessen oder der Schlüssel ersetzt wird**: Danach lassen sich frühere Läufe nicht mehr öffnen. Ältere Läufe werden mit der Zeit ausgedünnt. Ein Lauf, der Dateien umbenennen würde, schreibt nichts, solange in Obsidian **Interne Links automatisch aktualisieren** (Einstellungen → Dateien und Links) aus ist.

**Kontakt anlegen.** Ist `calendar-notes` installiert, trägt jede Personenkarte im Prüffenster den Knopf *Als Kontakt anlegen oder ergänzen*; geschrieben wird erst nach einer Vorschau.

**Modell-Prüfung (Vorgabe aus).** Unter *Einstellungen → Pseudonymizer → Modell-Prüfung* kann ein lokales Modell bei Läufen über Ordner oder den ganzen Vault und bei Importen nach noch unbekannten Namen suchen; du entscheidest über jeden Fund. Sie braucht die Desktop-App und einen Endpunkt auf diesem Rechner (über den LLM Endpoint Manager), und eine Weiterleitung an einen anderen Server oder Port wird abgelehnt, bevor Notiztext dorthin geht.

## Dateien von außerhalb des Vaults importieren

Nur am Desktop. Transkripte und andere Markdown-Dateien können schon pseudonymisiert in den Vault kommen, so landet ihr Klartext weder im Vault noch in der Dateiwiederherstellung oder im Sync-Verlauf. Lege unter *Einstellungen → Pseudonymizer → Import-Profile* ein Profil an: einen Quellordner außerhalb des Vaults (gelesen werden nur die Dateien direkt darin, sie werden nie geändert), ein Dateimuster und die Regel, ob jede Datei eine neue Notiz wird oder an eine nach Datum und Uhrzeit gefundene Notiz angehängt wird. Gestartet wird mit *Dateien aus einem Ordner importieren* oder im Reiter **Aktionen**. Du prüfst die Funde, kannst in der Vorschau markieren, was nicht gefunden wurde (Person, Organisation, Mail-Adresse, Postadresse, Telefonnummer, IBAN, sonstige Nummer), und bevor du die Vorschau bestätigst, wird keine Notiz geschrieben. Was du im Prüffenster entschieden hast, steht dann schon in der verschlüsselten Tabelle und bleibt dort, auch wenn du die Vorschau abbrichst. Das Ergebnis lässt sich wie jeder Lauf zurückholen; dabei verschwinden auch die Ordner, die der Import angelegt hat, wenn sie leer sind.

**Für einen Agenten.** Die Dateien in den Quellordner eines Profils legen, dann `obsidian vault=<vault> pseudonymizer:import profile=<name>` aufrufen. Der Befehl schreibt nie eine Notiz: Er antwortet `needs-review` und zeigt in Obsidian einen Hinweis, über den du die Prüfung öffnest. Ist *Kennnummern ohne Rückfrage ersetzen* an, können neue Kennnummern dabei schon ihren Eintrag in der verschlüsselten Tabelle bekommen. Die Antwort enthält keinen Dateinamen, keinen Text und keine Anzahl.

Eine früher importierte Begleitdatei bekommt ihren Link, wenn die Zusammenfassung erst später dazukommt; die Vorschau nennt sie. „Steht schon in der Notiz“ vergleicht ganze Zeilen im Abschnitt unter der Überschrift des Profils; ein Text mit weniger als 40 Zeichen gilt nie als vorhanden, er wird angehängt, und die Vorschau sagt, wenn er dort schon steht. Fehlt die Vorlage eines Profils im Vault, sagt die Vorschau es bei jeder Datei, die sie braucht.

## Kennnummern

IBAN, Steuer-ID und Rentenversicherungsnummer mit gültiger Prüfziffer werden erkannt. Die Einstellung *Kennnummern ohne Rückfrage ersetzen* (Vorgabe aus) ersetzt sie ohne Prüffenster, auch während du tippst: kurz nach dem Tippen steht in der bearbeiteten Notiz der Platzhalter, und ein Rückgängig holt die Nummern zurück. *Kennnummern in einem Ordner ersetzen* und *Kennnummern im ganzen Vault ersetzen* nehmen nur diese Nummern als neue Funde und lassen das Prüffenster aus; die Vorschau siehst und bestätigst du trotzdem. Werte, die die Tabelle schon kennt (Namen, Mail-Adressen und so weiter), werden wie in jedem Lauf ersetzt, auch in Dateinamen. Alles andere Neue bleibt stehen. Auch eine Ziffernfolge, die zufällig eine gültige Prüfziffer hat, wird ersetzt; der Lauf lässt sich zurückholen.

## Kommandozeile

Das Plugin meldet Befehle am Command Line Interface von Obsidian an (in den allgemeinen Einstellungen einschalten). Die Befehle brauchen Obsidian ab 1.12.2, dieses Plugin ohnehin 1.16.2. Sie laufen gegen die offene Desktop-App, antworten englisch und mit `format=json` als ein JSON-Umschlag mit dem Feld `ok`. In einem Vault, der nicht der Standard-Vault ist, erreicht sie nur `vault=<name>` **an erster Stelle**; ohne antwortet das CLI `Error: Command … not found`. Der Exit-Code des CLI ist auch bei Fehlern 0 und stderr bleibt leer; `obsidian-shell run` macht daraus Exit 20.

| Befehl | Parameter | Was er tut |
|---|---|---|
| `pseudonymizer:status` | | Nennt die Befehle und zeigt Zustand (bereit, gesperrt mit Grund, nicht eingerichtet), Schalter und Einstellungen (außer *Kennnummern ohne Rückfrage ersetzen*, *Auslassen* und *Muster-Datei*; von einem Import-Profil nur den Namen und die Ordner im Vault, in die es schreibt) und die Zahl der Gerätedateien, im Zustand bereit auch die der Einträge |
| `pseudonymizer:contains-placeholder` | `path=` oder `file=` | Liest: ob die Notiz Text in der Form eines Platzhalters enthält. Beurteilt nur die Form und liest keine Tabelle |
| `pseudonymizer:check-ids` | | Listet die Notizen, in denen eine Kennnummer (IBAN, Steuer-ID, Rentenversicherungsnummer) im Klartext steht, mit der Zahl der Stellen je Notiz; zeigt weder Werte noch Platzhalter |
| `pseudonymizer:import` | `profile=` | Bereitet den Import eines Profils vor und bittet in Obsidian um die Prüfung; schreibt nie eine Notiz |

`path=` ist ein genauer Pfad ab der Wurzel des Vaults, `file=` wird wie ein Wikilink aufgelöst.

Kein Parameter nimmt Klartext, und keine Antwort trägt einen Wert aus Notiz oder Tabelle, einen Platzhalter, eine Zuordnung oder einen Schlüssel. Die Antwort nennt die Notiz mit ihrem Pfad, ein Name im Dateinamen steht also darin. Pseudonymisieren gibt es hier nicht, auch nicht als Vorschau: Eine Antwort, die für vom Aufrufer gewählten Inhalt von der Tabelle abhängt, ließe ihn geratene Werte prüfen.

```
obsidian vault=<vault> pseudonymizer:contains-placeholder path=proof/holder.md
proof/holder.md contains at least one placeholder.
```

## Was es schützt und was nicht

**Es schützt gegen alle, die nur die Dateien deines Vaults sehen.** Dazu zählen Agenten mit Dateizugriff, der Sync-Dienst, ein Git-Remote, Backups und jede Kopie des Vault-Ordners. Sie sehen Platzhalter und eine verschlüsselte Tabelle.

**Nachdem du eine Person vergessen hast**, kannst auch du den Namen aus älteren Kopien der Tabelle nicht mehr herstellen, sobald alle Geräte nachgezogen haben und der gesicherte Wiederherstellungs-Code erneuert ist.

**Es schützt nicht gegen:**

- Jemanden an deinem entsperrten Obsidian: Die Anzeige zeigt den Klartext, und die Befehle können ihn herausgeben.
- Obsidians Fenster-Abzug, falls Obsidian seine Kopierweise ändert. Obsidian hält eine Kopie des sichtbaren Fensters im Profilordner; das Plugin hält Klarnamen aus Lesesicht, Live Preview und der Ansicht *Personen und Geräte* heraus, indem es sie in einem Teil der Seite zeigt, den Obsidian nicht kopiert (gemessen an Obsidian 1.15.1 und 1.16.1). Offene Fenster des Plugins (Prüffenster, Nachschlagen, Import, Kontakt, Wiederherstellungs-Code) sind davon nicht gedeckt. Das beruht auf einem Verhalten, das nicht zur Plugin-Schnittstelle gehört; ändert eine spätere Version es, warnt nichts. Was du in Obsidians eigene Suchfelder tippst, wird kopiert, Namen eingeschlossen.
- Andere Plugins im selben Obsidian. Der Schlüsselbund ist zwischen Plugins geteilt, und gerenderter Klartext steht in der Seite.
- Einen Agenten, der das laufende Obsidian fernsteuert und den Bildschirm oder die Seite liest.
- Verkettung über die Platzhalter: Dieselbe Person trägt überall denselben Platzhalter, wie oft jemand vorkommt und wer zusammen auftritt, bleibt sichtbar. Die Daten einer Person tragen die Kennung der Person; wer nur die Dateien sieht, erkennt also ohne die Tabelle, welche Adresse, Nummer und Mail-Adresse zusammengehören. Das ist gewollt, und es ist ein Seitenkanal.
- Werte, die ein angebundenes Plugin als Schlüssel behalten muss, etwa Nachrichten-IDs importierter Mails (`mail_id`, `in_reply_to`, `references`); sie bleiben im Klartext und tragen die Domain und teils den Nutzerteil des Absenders.
- Anhänge, PDFs und Bilder: Sie werden nicht erfasst.
- Re-Identifikation aus dem Kontext („die Kassenwartin im Verein X“).
- Was schon im Klartext in deinem Sync-Verlauf, in Git oder in einem Backup lag, bevor du pseudonymisiert hast.
- Reste eines überschriebenen Schlüssels im lokalen Speicher deines Obsidian-Profils, bis dessen Datenbank aufräumt. Einmal am Desktop gemessen: Die alte Fassung blieb dort auffindbar, nicht im Klartext, aber verschlüsselt mit dem Schlüssel deines Benutzerkontos. Auf einem Gerät, das seinen Schlüssel weitergedreht hat, ist deshalb zu erwarten, dass der alte Kettenschlüssel verschlüsselt im Profil liegen bleibt, bis die Datenbank verdichtet wird. Ob sich die alte Fassung mit dem Schlüssel des Kontos wieder lesen lässt, ist nicht gemessen.

### Vergessen: wann es vollständig ist

Vollständig vergessen ist eine Person erst, wenn die Fassung jedes Geräts die Marke trägt, alle Geräte auf demselben Schlüsselstand stehen und der gesicherte Wiederherstellungs-Code durch den aktuellen ersetzt und der alte vernichtet ist. Vorher kann, wer einen alten Schlüssel oder Code und eine alte Kopie der Tabelle hat, den Namen herstellen. Der Dialog und der Reiter *Geräte und Schlüssel* zeigen, was fehlt, etwa wie viele Geräte nachgezogen haben.

Weitere Grenzen des Vergessens:

- Vergessen wirkt auf den Eintrag mit allen Kennungen, die dieses Gerät als zusammengehörig kennt. Haben zwei Geräte dieselbe Person unabhängig angelegt und nicht abgeglichen, bleibt ein zweiter Eintrag mit dem Namen bestehen, bis du auch ihn vergisst. Der Dialog nennt Geräte, deren Fassung noch nicht gelesen werden konnte.
- Ein Gerät, das seinen Schlüssel weitergedreht hat, kann Gerätedateien mit älterem Stand nicht mehr lesen. Was ein anderes Gerät seit dem letzten Abgleich angelegt hat, ist dort erst wieder lesbar, wenn jenes Gerät nachgezogen hat; bis dahin stehen diese Platzhalter als Platzhalter da, und es geht nichts verloren.
- Wird eine Mail vom Server neu gerendert, nachdem der Absender vergessen wurde, kommt der Klartext zurück; das Prüffenster zeigt ihn als neue Person.
- Ein Wert, den du von einer Person abgehängt hast, bleibt ein eigener Eintrag. Der Platzhalter in den Notizen trägt weiter die alte Kennung, und ein Werkzeug, das nur die Dateien liest, sieht weiter die alte Zuordnung. Platzhalter in Notizen umzuschreiben gehört nicht zu Version 1.
- Eine Entscheidung „Hier lassen“ auf einem Gerät, das Bindung und Vergessen-Marke nie zusammen gesehen hat, behält ihren Text, bis alle Geräte nachgezogen haben.
- Frühere Läufe über Ordner oder den Vault, auch Importe, lassen sich nicht mehr zurückholen, nachdem eine Person vergessen oder der Schlüssel ersetzt wurde, auch wenn ein anderes Gerät das getan hat und dieses nachgezogen hat. Hol vorher zurück, was du rückgängig machen willst.

## Konfiguration

Einstellungen → Pseudonymizer. Zuerst die Hilfe, dann das Verhalten beim Kopieren, die Erkennungsregeln (Muster, Anrede und Gruß, Signaturblöcke, Kopfzeilen im Text, Postadressen, *Kennnummern ohne Rückfrage ersetzen* und eine *Muster-Datei* mit eigenen Mustern), die Ordner, die Läufe auslassen (*Auslassen*), die Import-Profile (nur am Desktop), der Ordner der Tabelle und der Eintrag in der Statusleiste. Ist eine Muster-Datei eingestellt, die fehlt, zu groß oder keine gültige Datei ist, ersetzen *Diese Notiz pseudonymisieren*, Läufe, Importe und die Plugin-API nichts, bis du sie berichtigst; nur *Auswahl pseudonymisieren* geht weiter. **Ein einzelnes ungültiges Muster in einer gültigen Datei hält nichts an:** Es wird ausgelassen, und was es finden sollte, bleibt ohne Meldung im Klartext. Sieh nach jeder Änderung in die Einstellungen, dort stehen solche Muster als *Nicht verwendet*. Wähle den Ordner der Tabelle vor dem Einrichten. Ihn später zu ändern verschiebt nichts, und er darf keinen Ordner nutzen, dessen Name mit einem Punkt beginnt.

`data.json` trägt die Einstellungen und je Import-Profil eine Liste früherer Importe (Zeit, Kennung des Laufs und SHA-256-Werte von Dateiinhalt, Name der Quelldatei und Zielpfad), nie einen Namen, einen Wert oder einen Platzhalter aus deinen Notizen im Klartext. **Was du selbst in die Einstellungen einträgst, steht dort im Klartext**, auch wenn es einen Namen enthält: die Ordner unter *Auslassen*, Name, Ordner und Vorlage eines Import-Profils, der Ordner der Tabelle und der Pfad der Muster-Datei. Die Prüfwerte sind nicht gesalzen: Wer einen Dateinamen oder Inhalt genau errät, kann ihn bestätigen. Die Ausnahmeliste liegt in der verschlüsselten Tabelle.

## Funktionsweise

Eine Notiz trägt `Hallo Person_k3x9m2ab7q_2, Mail Person_k3x9m2ab7q_Mail`, wo du `Hallo Max, Mail max@example.org` geschrieben hast (die erste Schreibweise eines Namens trägt keinen Zähler, jede weitere einen). Ein Platzhalter hat die Form `<Person|Organisation>_<zehn Zeichen>`, wahlweise gefolgt von einem Feld (`Mail`, `Telefon`, `Adresse`, `IBAN`, `Nummer`, in einem englischen Vault `Phone`, `Address`, `Number`) und einem Zähler ab 2 für eine weitere Schreibweise oder einen weiteren Wert. Ein Wert, der niemandem gehört, beginnt stattdessen mit dem Feld, etwa `Telefon_k3x9m2ab7q`. Die Kennung ist reiner Zufall, deshalb lässt sich ein vergessener Name auch mit dem Schlüssel nicht durch Ausprobieren bestätigen.

Jedes Gerät schreibt die Zuordnung in seine eigene Datei, und jedes Gerät liest die Vereinigung aller Dateien, die es öffnen kann. Einträge kommen nur hinzu; eine Vergessen-Marke gewinnt gegen alles. Die Dateien sind mit AES-256-GCM über WebCrypto versiegelt, mit einem Schlüssel, der bei jedem Vergessen weitergedreht wird. Es gibt keine selbstgebaute Kryptografie: Das Plugin nutzt die gemeinsamen Bausteine des Kits und kein eigenes Verfahren.

Das Erkennen ist regelbasiert und läuft lokal: bekannte Werte, Muster (Mail-Adresse, Telefonnummer sowie IBAN, Steuer-ID und Rentenversicherungsnummer mit gültiger Prüfziffer), Anrede und Gruß, Signaturblöcke, Kopfzeilen im Text und Postadressen (mit niedriger Sicherheit). Überlappende Treffer werden aufgelöst: Der längere gewinnt. In Code (in Backticks oder einem Block mit Zaun), in Link-Zielen (außer `mailto:`), in URLs, in Tags, in Kommentaren und in Formeln wird nichts ersetzt.

### Grenzen

Jede davon ist bekannt und wird nicht verschwiegen.

**Was das Erkennen verfehlt oder falsch macht**

- Ein unbekannter Dritter mitten im Satz ohne Anrede („die Kollegin Schmidt“) wird nicht gemeldet und steht beim unbeaufsichtigten Import im Klartext. Du schließt die Lücke, indem du den Text ansiehst und die Stelle markierst.
- Weitere Grenzen der Regeln: Initialen („J. R. Tolkien“) sind keine Namen; Zeilen mit „An:“, „To:“ und „Cc:“ sind keine Kopfzeilen; eine Straße ohne zusammengesetzte Endung („Am Markt 5“) ist keine Adresse; ein Titel, den die Liste nicht kennt („Dipl.-Ing.“), beendet eine Anrede; die Anrede nimmt höchstens drei Wörter, ein Substantiv hinter einem Namen wird also als Teil davon gelesen. Jede davon ist ein Kandidat, den du von Hand markieren kannst.
- Eine Nummer, Telefonnummer oder IBAN, die du von Hand markiert hast und die die Regeln nicht erkennen (etwa eine Kundennummer `KD-4711`), wird nur in dem Lauf ersetzt, in dem du sie markiert hast; andere Notizen und spätere Läufe finden und melden sie nicht, markiere sie dort also noch einmal. Auch ein bekannter Name, der mit einem anderen Zeichen als einem Buchstaben oder einer Ziffer beginnt oder mit einem anderen Zeichen als einem Buchstaben, einer Ziffer oder einem Punkt endet (etwa `Yahoo!` oder `Verein (Nord)`), wird in einem Text nicht gefunden, und nichts meldet ihn.
- Nachrichten-IDs und Anhänge bleiben, wie oben aufgeführt.
- Ein Wert in einem Wikilink-Ziel (`[[Max Mustermann]]`) bleibt stehen; der Anzeigetext nach `|` wird ersetzt.
- `mailto:`-Links führen nach dem Ersetzen ins Leere: Eine Mail-Adresse wird auch in einem `mailto:`-Ziel und in einem Autolink ersetzt.

**Wo der Klartext nicht angezeigt wird, und wohin er hinausgeht**

- Eigenschaften, Bases, Suche, Dateiliste, Graph und Tab-Titel zeigen Platzhalter. Eine Base über Mail-Notizen zeigt in der Absender-Spalte Platzhalter.
- **Exporte zeigen Platzhalter, der Bildschirm Klartext.** Der Klartext steht in einem Teil der Seite, den Kopien der Seite nicht mitnehmen. Alles, was die gerenderte Notiz kopiert oder serialisiert, bekommt Platzhalter, auch während der Klartext eingeblendet ist: Obsidians eigener PDF-Export (am Desktop mit Obsidian 1.15.1 gemessen, auch mit Einbettungen und einer langen Notiz; Inhalt, den ein anderes Plugin erst nachträglich in die Seite einhängt, ist nicht abgedeckt) und Exporter wie EPUB, Paperize und Letterhead, soweit sie die gerenderte Seite kopieren. Das Plugin hat keinen eigenen Export. Was nur die laufende Seite anzeigt, etwa Chat-Blasen, zeigt Klartext, ebenso der Bild-Export eines Canvas, der den Bildschirm aufnimmt. Plugins, die Klarnamen brauchen, holen sie mit `restore` aus der Plugin-API.
- **Die Suche in der Lesesicht findet Platzhalter, keine Klarnamen.** Strg/Cmd+F in der Lesesicht findet `Person_…`, nicht den Namen, der an seiner Stelle steht. Die Vault-Suche zeigt wie bisher Platzhalter.
- Kopieren aus dem Editor in Live Preview: **Ohne Auswahl kopiert CodeMirror die ganze Zeile**, und das ist der Dateitext mit Platzhaltern, auch mit *Was ich sehe*. Mit Auswahl und *Was ich sehe* wird je Stelle ersetzt; unbekannte, vergessene und nicht lesbare Platzhalter und alles in Link- und Bildzielen (außer `mailto:`), nackten URLs, Wikilink-Zielen, Kommentaren, Mathe und Code bleibt in der Regel Platzhalter; der Anzeigetext eines Links und der Text nach `|` in einem Wikilink bekommen Klartext (die Bereiche werden über das ganze Dokument gerechnet, Code, der vor der Auswahl beginnt, zählt also mit).
- Zieht man markierten Text aus der Lesesicht heraus, soll das der Einstellung zum Kopieren folgen: ab Werk Platzhalter, Klartext nur mit *Was ich sehe*. Das Plugin setzt die Daten des Zugs wie beim Kopieren, aber das ist **im echten Obsidian noch nicht gemessen**; sieh also nach, was ankommt.
- Die Laufzeit in sehr großen Notizen ist **im echten Obsidian noch nicht gemessen**.

**Namen und Notizen**

- Dateinamen: Ein Platzhalter in einem Dateinamen wird nur mit einem Trennzeichen wiedergefunden. Bei einem bekannten Wert ist der Rückweg nicht byte-gleich: Ein Unterstrich neben der ersetzten Stelle kommt als Bindestrich zurück, und der Wert kommt in der Schreibweise der Tabelle zurück (`Rechnung_Max_Mustermann.pdf` kommt als `Rechnung-Max Mustermann.pdf` zurück). Eine noch unbekannte Mail-Adresse kommt byte-gleich zurück, weil das Wort davor zum Wert gehört. Die Endung wird nie gelesen. Bekannte Werte mit Bindestrich (`Hans-Peter Muster`, `max-muster@example.org`) werden auch im Dateinamen ganz ersetzt; eine noch unbekannte Mail-Adresse liest das Plugin dort gierig: Bindestriche und Unterstriche gehören zu ihrem lokalen Teil, ein Wort davor verschwindet also mit im Platzhalter (`Rechnung-max@example.org.pdf` wird ein Platzhalter für `Rechnung-max@example.org`; zu viel zu ersetzen ist der ungefährliche Fehler). Ein Leerzeichen, eine Klammer, ein Platzhalter oder ein anderer Wert davor (ein bekannter Name, eine Telefonnummer) beenden die Adresse; dieser Wert bleibt ein eigener. Eine bekannte Adresse, eine aus dem Mail-Kopf, eine in `keep` und eine auf der Ausnahmeliste gehen vor und ersetzen nur sich selbst, mit bekannter `max@example.org` behält `hans-max@example.org.pdf` also `hans-` im Klartext. Hängt eine Telefonnummer nur über Bindestriche oder Unterstriche am `@` (`030-1234567@example.com`), kommt sie als Ganzes in den Mail-Wert; beantwortest du diese Adresse mit *hier lassen*, bleibt die Nummer mit stehen, auch wenn die Tabelle sie kennt. Ein Platzhalter direkt vor einem `@` (`Person_…_2@example.com.pdf`) und eine zweite Domain direkt hinter der ersten (`x@example.com@example.org.pdf`) lassen die Domain dahinter im Klartext.
- „Hier lassen“ hängt am Pfad der Notiz. Wer die Notiz umbenennt, verliert es.
- Eigenschaften: Eine Eigenschaft, deren Wert kein einfacher Text und keine flache Liste ist (Blockskalare, Fortsetzungszeilen, eine Liste von Objekten, ein Kommentar im Wert), wird **ausgelassen und in der Meldung mit Namen genannt**, nie umgeschrieben; ihre Zeilen bleiben byte-gleich. **Weder angesehen noch gemeldet** werden von *Diese Notiz pseudonymisieren* eine Eigenschaft mit weiteren Eigenschaften darunter und eine Eigenschaft, deren Name etwas anderes enthält als die Buchstaben A bis Z, Ziffern, Unterstrich, Leerzeichen, Punkt oder Bindestrich (etwa `Empfänger`), ein Wert, der erst in der Zeile unter dem Namen der Eigenschaft beginnt, eine Liste mit einer Leerzeile oder einem Kommentar vor dem ersten Punkt, Kommentarzeilen und die Namen der Eigenschaften selbst: Sieh dort selbst nach. Die Vorschau eines Laufs über einen Ordner oder den Vault nennt solche Notizen unter „Eigenschaften nur teilweise erfasst“. Das Plugin behandelt eine Eigenschaft nur als einfach, wenn Obsidians eigenes Lesen (`parseYaml`) des Frontmatter-Blocks des Texts, den es ändert, dasselbe ergibt wie sein Lesen. Datum, Zeit, Wahrheitswerte und `null` gehen nie an das Erkennen.
- Eine Auswahl, die an ein Wortzeichen grenzt oder schon einen Platzhalter enthält, wird abgelehnt.

**Schlüssel, Geräte und Sync**

- **Schlüssel ersetzen bei Sync-Verzug:** Andere Geräte sperren sich über eine Abschlussdatei unter der alten Kette. Die Datei liegt 64 Stände über dem höchsten Stand, den das ersetzende Gerät gelesen hat; ein Gerät, das wegen eines verspäteten Syncs schon bis zu 64 Stände weitergedreht hat, öffnet sie mit seinem Schlüssel und sperrt sich. Erst ein Gerät, das noch weiter vorn liegt, kann die Datei nicht öffnen und bleibt bereit; sein Code wird auf dem ersetzenden Gerät abgelehnt, sobald irgendeine Abschlussdatei dieser Kette im Ordner liegt. Dieser Fall ist hingenommen und nicht geschlossen.
- **Mit Klartext kopieren und das Frontmatter:** Klartext wird nur dort eingesetzt, wo das Plugin auch ersetzen würde. Im Frontmatter wird jeder Eigenschaftswert für sich geprüft: Ein Wert, der eine Adresse (`cover: https://…`) oder Code ist, und das Ziel eines Wikilinks behalten den Platzhalter; der Text nach `|` in einem Wikilink wird Klartext. Schlüssel am Zeilenanfang und Kommentarzeilen werden nie zurückgesetzt, Fortsetzungszeilen nur, wenn sie mit einem Aufzählungszeichen beginnen.
- Ein entferntes Gerät verliert, was nur es kannte, wenn seine Datei nicht mehr lesbar war.
- Vergessen zwei Geräte gleichzeitig, kann ein Gerät noch einmal weiterdrehen müssen; das Plugin tut das selbst.
- Obsidian Sync lässt Dateien mit der Endung `.pseudo` aus, solange *Sync all other types* aus ist (siehe Voraussetzungen); mit eingeschalteter Einstellung an beiden Geräten kam die Datei byte-gleich an (einmal gemessen, Mac zum iPhone).
- Am Telefon zeigt die Lesesicht Klartext wie am Desktop, und *Diese Notiz pseudonymisieren* samt Prüffenster funktioniert (an einem iPhone mit Pseudonymizer 0.7.3 gemessen). Live Preview mit Cursor und Tastatur ist dort **noch nicht gemessen**. Was die Anzeige braucht, ist einmal an einem iPhone gemessen (iOS 18.7, Obsidian 1.15.1): Obsidians Schlüsselbund behält den Schlüssel über einen Neustart der App, und WebCrypto (AES-GCM, HKDF, HMAC, AES-KW, PBKDF2) ist vorhanden und schnell.
- Am iPhone liegen der Titel und das Kreuz zum Schließen des Prüffensters unter der Uhr und der Dynamic Island (gemessen mit Pseudonymizer 0.7.2, in 0.7.3 ist die Anordnung dieselbe). Alle anderen Knöpfe sind frei: Schließe das Fenster mit *Abbrechen*.
- Gehen alle Geräte und jeder gesicherte Code verloren, lassen sich die Platzhalter nie mehr in Namen zurückverwandeln. Die Notizen bleiben lesbar.

## Dokumentation

- [Dokumentationsindex](https://github.com/johannes-kaindl/pseudonymizer/blob/main/docs/README.md)

## Lizenz

Code: AGPL-3.0-or-later ([LICENSE](LICENSE)). Dokumentation: CC BY-SA 4.0 ([LICENSE-DOCS](LICENSE-DOCS)). Doppellizenz auf Anfrage: [LICENSING.md](LICENSING.md).
