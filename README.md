# Pseudonymizer

> 🇬🇧 English · [🇩🇪 Deutsch](README.de.md)

**Replaces personal data in your notes with stable placeholders, keeps the mapping encrypted in your vault and shows the plain text while you read.**

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](LICENSE) [![Docs: CC BY-SA 4.0](https://img.shields.io/badge/docs-CC%20BY--SA%204.0-lightgrey.svg)](LICENSE-DOCS) ![Platform](https://img.shields.io/badge/platform-Obsidian%201.16.2%2B%20%C2%B7%20desktop%20%26%20mobile-7c3aed)

<p align="center"><img src="https://raw.githubusercontent.com/johannes-kaindl/pseudonymizer/main/docs/images/hero-clip.webp" width="800" alt="A note named Surprise party, shown twice. The command Pseudonymize this note finds the name Alex Sample, the review window offers Replace. Afterwards the source view above reads Person_6rjt2rwy7w, the reading view below still reads Alex Sample."></p>

<p align="center"><i>Pseudonymize this note</i> finds a name, you confirm it, and the file holds a placeholder. Above is the file in source mode, below the reading view. The pauses are cut for reading.</p>

Agents with file access, sync services, Git remotes and backups see your notes as plain files. Pseudonymizer replaces names, addresses, phone numbers and similar values in those files with placeholders, so that these readers see placeholders and an encrypted table instead of the people. In Obsidian itself the plain text comes back while you read.

This is pseudonymization, not anonymization. The plugin does not claim to anonymize, and it is no legal advice.

## Features

- **Stable placeholders** — the same person carries the same placeholder everywhere, so agents can still recognise who is who without knowing the name. The data of a person (mail address, phone number, address, IBAN) carries the identifier of that person only after you confirmed that it belongs to them. The one exception is an IBAN or German tax ID in a signature block, where such numbers are replaced without asking (see Identification numbers): it is assigned to the person named there if the table knows that name.
- **Encrypted mapping in the vault** — the table lives in a folder of your vault, one file per device, so two devices never overwrite each other and a sync conflict cannot lose a mapping. The key lives in Obsidian's secret storage and never in a file.
- **Plain text while reading** — reading view and Live Preview show the plain text in place of the placeholder, and the file itself never changes. A switch per device turns it off. Source mode shows placeholders.
- **Review window** — new findings are decided by you before anything is written: replace, keep here, or always keep. The exception is identification numbers if you let the plugin replace them without asking (see Identification numbers).
- **Existing notes** — pseudonymize a selection or a whole note, including its text properties.
- **Persons and exceptions** — search the table, merge two entries, detach a value that was assigned wrongly, keep texts on an exception list.
- **Forgetting** — a person can be forgotten for good; the limits are listed below and in the dialog.
- **Plugin API** — other plugins can pseudonymize text before they send it somewhere and restore it afterwards.

## Requirements

- **Obsidian 1.16.2+**, desktop and mobile.
- The table is a file with its own extension (`.pseudo`) in your vault, and your sync has to transfer files of that type, or your other devices do not see the table. **With Obsidian Sync, turn on *Sync all other types* under Settings → Sync → Selective sync on every device** and restart Obsidian: by Obsidian's help, Sync transfers only images, audio, videos and PDFs besides notes by default, and the setting does not sync between devices. Measured once with Obsidian Sync from a Mac to an iPhone: a `.pseudo` file did not reach the phone within six days, while its folder did (the selective sync settings were not read). Measured again with the setting on at both devices (Obsidian 1.15.1, Mac and iPhone): the `.pseudo` file reached the phone byte for byte (same length and SHA-256). The plugin cannot check your sync and says so during setup.
- The plugin itself sends your text over the network only if you turn on the model check (off by default). It then sends the text, the text properties and the file names of the notes and import files, with placeholders, to a language model on this computer and refuses every other address for it. Whatever the plugin has not replaced, such as names it does not know yet or values you chose to keep, is in plain text in it, because the model is meant to find what is still missing. A local server that forwards on its own is outside what the plugin can see (Ollama models ending in `cloud` are refused). While the plugin's settings are open, even with the check off, and during a check, the plugin may also ask the endpoint in use directly for the type of the server and the models it has loaded. That endpoint can be on another computer. The request holds no note text, but the model name and the API key if they are set for the endpoint; if the server redirects it, the key goes along. Endpoint and model come from the LLM Endpoint Manager, which may contact the servers you configured there.
- If you save a contact from the review window, its values go in plain text to your address book provider through `calendar-notes` and, unless you pseudonymize that address book there, also into a contact note in your vault.

## Install

The plugin can be installed in three ways.

### From Obsidian's Community plugins browser

Recommended: **Settings → Community plugins → Browse**, search for *Pseudonymizer*, **Install**, **Enable**.

### Manually

Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/johannes-kaindl/pseudonymizer/releases/latest), copy them into the folder `pseudonymizer` inside your vault's plugin folder (`<vault>/.obsidian/plugins/`) and enable the plugin under **Settings → Community plugins**.

### With BRAT

Add `johannes-kaindl/pseudonymizer` as a beta plugin in the BRAT plugin.

## Usage

Unless the text names a button, a tab or a setting, everything below is a command in the command palette. Commands carry an icon, so they are reachable on a phone as well, except *Import files from a folder* (desktop only). Examples in this README use invented values only (`Max Mustermann`, `max@example.org`).

**Set up.** *Set up* creates a new key and the first device file in the folder you chose in the settings. You choose the language of the placeholders once for the whole vault (they name a field in that language, for example `Person_k3x9m2ab7q_Phone` in English and `Person_k3x9m2ab7q_Telefon` in German). Then the plugin shows the **recovery code** once. Save it in a password manager; setup only goes on after you confirm that you have saved it. If the folder already holds device files, the plugin points you to *Enter recovery code* instead of setting up again.

**A further device.** The device finds device files but no key and reports *Locked*. *Enter recovery code* takes the code (paste it from your password manager), checks the typing check symbol, opens the table and writes this device's own file. *Show recovery code* shows the code again on any unlocked device. A new profile, a new vault ID or a new device means: enter the code once.

**Show plain text.** *Toggle plain text* (and, on desktop, the status bar item) switches the display per device; the state is not synced. The plain text appears in reading view and Live Preview with a dotted underline, and the tooltip names the placeholder. With the cursor or selection on a placeholder in Live Preview, you see the placeholder.

<img src="https://raw.githubusercontent.com/johannes-kaindl/pseudonymizer/main/docs/images/hero.png" width="820" alt="The same note twice: on the left the file in source mode with placeholders, on the right the reading view showing the plain text">

**Copy.** By default, copying from the reading view yields placeholders, also where plain text is shown. In the settings, *Copying gives → What I see* turns that around. *Copy with plain text* hands out the plain text; while *Copying gives* is set to *What I see*, the command *Copy with placeholders* is there as well. In the editor both copy the selection, or the whole note if nothing is selected; in the reading view always the whole note. Plain text only goes out when this device can read every placeholder of the text; otherwise nothing is copied and a notice names the placeholders. Forgotten placeholders stay placeholders. Plain text is meant for running text: in link and image targets (except `mailto:`), bare URLs, comments, math, wikilink targets and code in backticks or a fenced block placeholders normally stay, and the notice counts them. The text after `|` in a wikilink becomes plain text. **This does not catch every case, so read the copied text before you paste it into another app.**

**Pseudonymize.** *Pseudonymize selection* asks what the selection is and whom it belongs to. *Pseudonymize this note* looks through the text and the text properties. If there are new findings, it opens the review window: one card per new value with *Replace*, *Keep here* (this note only, remembered) and *Always keep* (exception list), plus *Belongs to* (an existing person, a new one or nobody) and a way to mark further places by hand. Values the table already knows are replaced along with them, without a card. Cancel and Esc write nothing, neither to the note nor to the table. If there are no new findings, no window opens and the known values are replaced at once; use *Pseudonymize selection* for a place the plugin did not find. The note is written in one step, and only if it did not change while you decided. The plugin keeps no snapshot, because that would lie around in plain text; Obsidian's undo and file history are the way back. A note that comes from mailstone is not touched here; use the mailstone command *Re-render mail note from its original*.

<img src="https://raw.githubusercontent.com/johannes-kaindl/pseudonymizer/main/docs/images/review.png" width="600" alt="The review window: two new findings, each with the ways Replace, Keep here and Always keep and a choice of whom it belongs to">

**Persons and devices.** *Open persons and devices* has four tabs. *Persons* searches by any form of a value, shows values and forms of an entry, merges two entries (both identifiers keep resolving; this version does not split them again), detaches a value and starts forgetting. *Exceptions* is the list of texts the plugin leaves alone when it looks for names and values itself; *Pseudonymize selection* does not ask this list, because there you choose the text. *Devices and keys* shows the state per device, the state of the saved recovery code and what is still missing after a forgetting. *Actions* starts runs over a folder or the whole vault and, on desktop, imports, and lists the recent runs. *Search by plain name* opens Obsidian's search with all placeholders of an entry; the search index itself stays free of plain text. *Look up placeholder* shows who a placeholder stands for.

<img src="https://raw.githubusercontent.com/johannes-kaindl/pseudonymizer/main/docs/images/persons.png" width="600" alt="The tab Persons with one entry opened: name, mail address and phone number, each with its placeholder and a button to detach the value">

<img src="https://raw.githubusercontent.com/johannes-kaindl/pseudonymizer/main/docs/images/devices.png" width="600" alt="The tab Devices and keys: this device and a second device, both read, with the saved recovery code and the buttons for key and forgetting">

**Forget a person.** *Forget person* asks for confirmation and lists the values that become unreadable, so you can detach a value that belongs to someone else first. Then this device marks the identifiers of the entry as forgotten, removes the values from its version, turns the key one step forward and writes its device file again. Every other device follows the next time it reads. See below for when a person is forgotten completely.

**Replace key and remove device.** *Replace key* creates a new random key and writes this device's version again under it; every other device is locked until you enter the new recovery code there. It is the answer to a lost device, because removing a device does not take its access away. *Remove device*, a button at the other device in the tab *Devices and keys*, takes a device that never catches up out of the list, after taking over everything readable from its file; if the file cannot be read any more, whatever only that device knew is lost, and the dialog says so.

**For other plugins.** The plugin offers a plugin API v1 (`status`, `transform`, `restore`, `containsPlaceholder`) at `app.plugins.plugins.pseudonymizer.api`. `transform` returns only after new assignments are written; it is all or nothing and deterministic. `restore` is synchronous and reports placeholders it cannot resolve (`unknown`) separately from forgotten ones (`forgotten`); a consumer that sends something out treats a non-empty `unknown` like *locked*. There is no `forget` in version 1. The contract is the file `pseudonymizer-source` in `obsidian-kit`. By default `restore` puts the plain text back everywhere, also in link targets, image URLs, HTML attributes and code; the calling plugin is responsible for where the text goes next. With the optional `skipAddressesAndCode: true` it restores only where `transform` would replace, the same zones as the plugin's own surfaces (reading view, Live Preview, the copy commands): placeholders in link and image targets, bare URLs (also inside HTML attributes such as `href`), code, comments, math, embeds, tags and wikilink targets stay (the alias after `|` is restored; this does not catch every case, so a caller that sends the text out checks it itself), the target of `mailto:` is restored, and in the front matter each property value is checked on its own. Placeholders left standing count neither in `unknown` nor in `forgotten`.

**A whole folder or the vault.** *Pseudonymize folder* and *Pseudonymize the whole vault*, or the tab **Actions** of the view *Persons and devices*, start a run: you review all new findings once, see a preview and then write. The run is saved sealed, so you can take it back afterwards with *Restore run*, but **only until a person is forgotten or the key is replaced**: after that, earlier runs can no longer be opened. Older runs are thinned out over time. A run that would rename files writes nothing unless Obsidian's **Automatically update internal links** (Settings → Files and links) is on.

**Create a contact.** With `calendar-notes` installed, every person card of the review window carries the button *Create or extend contact*; nothing is written before a preview.

**Model check (off by default).** Under *Settings → Pseudonymizer → Model check*, a local model can look for names that are still unknown during runs over folders or the whole vault and during imports; you decide about every finding. It needs the desktop app and an endpoint on this computer (through the LLM Endpoint Manager), and a redirect to another server or port is refused before any note text is sent there.

## Import files from outside the vault

Desktop only. Transcripts and other Markdown files can enter the vault already pseudonymized, so their plain text never lands in the vault, in file recovery or in the sync history. Add a profile under *Settings → Pseudonymizer → Import profiles*: a source folder outside the vault (only files directly in it are read, and they are never changed), a file pattern, and whether each file becomes a new note or is appended to an existing note found by date and time. Start it with *Import files from a folder* or on the **Actions** tab. You review the findings, can mark in the preview what was not found (person, organisation, mail address, postal address, phone number, IBAN, other number) and no note is written before you confirm the preview. What you decided in the review is already in the encrypted table by then and stays there if you cancel the preview. The result can be restored like any run, and restoring also removes folders the import created, if they are empty.

**For an agent.** Put the files into the source folder of a profile, then run `obsidian vault=<vault> pseudonymizer:import profile=<name>`. The command never writes a note: it answers `needs-review` and shows a notice in Obsidian, where you open the review. With *Replace identification numbers without asking* on, new identification numbers can already get their entry in the encrypted table at this point. The answer holds no file name, no text and no count.

A companion file that was imported earlier gets its link when the summary arrives later, and the preview lists it. "The text is already in the note" compares whole lines in the section under the heading of the profile; a text shorter than 40 characters is never treated as present, so it is appended and the preview says when it already stands there. If the template of a profile is missing from the vault, the preview says so for each file that needs it.

## Identification numbers

IBAN, German tax ID and pension insurance number with a valid check digit are recognized. The setting *Replace identification numbers without asking* (off by default) replaces them without the review window, also while you type: shortly after typing, the note you are editing holds the placeholder, and one undo brings the numbers back. *Replace identification numbers in a folder* and *… in the whole vault* take only these numbers as new findings and skip the review window; you still see the preview and confirm it. Values the table already knows (names, mail addresses and so on) are replaced as in any run, also in file names. Everything else that is new stays as it is. A run of numbers that happens to have a valid check digit is replaced too; restore the run to undo it.

## Command line

The plugin adds commands to Obsidian's command line interface (switch it on in Obsidian's general settings). The commands need Obsidian 1.12.2 or newer, and this plugin needs 1.16.2 anyway. They run against the running desktop app, answer in English, and with `format=json` as one JSON envelope with an `ok` field. In a vault that is not the default vault only `vault=<name>` **as the first argument** reaches them; without it the CLI answers `Error: Command … not found`. The exit code of the CLI is 0 also on errors and stderr stays empty; `obsidian-shell run` turns such an answer into exit code 20.

| Command | Parameters | What it does |
|---|---|---|
| `pseudonymizer:status` | | Lists the commands and shows the state (ready, locked with the reason, not set up), the switches and settings (except *Replace identification numbers without asking*, *Leave out* and *Pattern file*; of an import profile only its name and the vault folders it writes to), and counts of device files and, while ready, of entries |
| `pseudonymizer:contains-placeholder` | `path=` or `file=` | Reads: whether the note holds text in the form of a placeholder. Judges the form alone and reads no table |
| `pseudonymizer:check-ids` | | Lists the notes that hold an identification number (IBAN, German tax ID, pension insurance number) as plain text, with the number of places per note; shows no value and no placeholder |
| `pseudonymizer:import` | `profile=` | Prepares the import of a profile and asks for your review in Obsidian; never writes a note |

`path=` is an exact path from the vault root, `file=` is resolved like a wikilink.

No parameter takes plain text, and no answer holds a value from a note or from the table, a placeholder, a mapping between the two or a key. An answer names the note by its path, so a name in a file name appears there. Pseudonymizing is not offered here, neither as a preview: an answer that depends on the table for content the caller chose would let the caller test guessed values.

```
obsidian vault=<vault> pseudonymizer:contains-placeholder path=proof/holder.md
proof/holder.md contains at least one placeholder.

obsidian vault=<vault> pseudonymizer:contains-placeholder file=plain format=json
{"contract":1,"ok":true,"command":"pseudonymizer:contains-placeholder","effect":"none","paths":[],"data":{"note":"proof/plain.md","contains_placeholder":false}}
```

## What it protects and what it does not

**It protects against everyone who sees only the files of your vault.** That includes agents with file access, the sync service, a Git remote, backups and any copy of the vault folder. They see placeholders and an encrypted table.

**After you forget a person**, even you cannot rebuild the name from older copies of the table, once every device has caught up and the saved recovery code has been renewed.

**It does not protect against:**

- Someone at your unlocked Obsidian: the display shows the plain text and the commands can hand it out.
- Obsidian's window snapshot, if Obsidian changes how it copies the window. Obsidian keeps a copy of the visible window in its profile folder; the plugin keeps plain names in Reading view, Live Preview and the *Persons and devices* view out of it by showing them in a part of the page that Obsidian does not copy (measured with Obsidian 1.15.1 and 1.16.1). Open windows of the plugin (review, lookup, import, contact, recovery code) are not covered by this. This rests on behaviour of Obsidian that is not part of its plugin API, and there is no warning if a later version changes it. What you type into Obsidian's own search fields is copied, names included.
- Other plugins in the same Obsidian. The secret storage is shared between plugins, and rendered plain text is in the page.
- An agent that remote-controls the running Obsidian and reads the screen or the page.
- Linking by placeholder: the same person carries the same placeholder everywhere, so how often someone appears and who appears together stays visible. The data of a person carry the identifier of the person, so anyone who sees only the files can tell without the table which address, number and mail address belong together. That is intended, and it is a side channel.
- Values that a connected plugin has to keep as keys, such as message IDs of imported mail (`mail_id`, `in_reply_to`, `references`); they stay in plain text and carry the domain and sometimes the user part of the sender.
- Attachments, PDFs and images: they are not covered.
- Re-identification from the context ("the treasurer of club X").
- Whatever already sat in plain text in your sync history, in Git or in a backup before you pseudonymized it.
- Traces of an overwritten key in the local storage of your Obsidian profile, until its database cleans up. Measured once on the desktop: the old version stayed findable there, not in plain text but encrypted with the key of your user account. It is therefore to be expected that on a device that turned its key forward, the old chain key can lie encrypted in the profile until the database is compacted. Whether the old version can be read again with that account key was not measured.

### Forgetting: when it is complete

A person is forgotten completely only when the version of every device carries the mark, all devices are on the same key stand, and the saved recovery code has been replaced by the current one and the old one destroyed. Until then, anyone who has an old key or code and an old copy of the table can recover the name. The dialog and the tab *Devices and keys* show what is missing, for example how many devices have caught up.

More limits of forgetting:

- Forgetting acts on the entry with all identifiers this device knows to belong together. If two devices created the same person independently and have not synced, a second entry stays, with the name, until you forget that one as well. The dialog names devices whose version could not be read yet.
- A device that turned its key forward cannot read device files of an older stand any more. What another device created since the last sync is readable there again only after that device has caught up; until then these placeholders stay placeholders, and nothing is lost.
- If a mail is rendered again from the server after the sender was forgotten, the plain text comes back; the review window shows it as a new person.
- A value you detached from a person stays an entry of its own. The placeholder in the notes still carries the old identifier, and a tool that only reads the files still sees the old assignment. Rewriting placeholders in notes is not part of version 1.
- A decision "keep here" that sits on a device which never saw the binding and the forget mark together keeps its text until all devices have caught up.
- Earlier runs over folders or the vault, imports included, can no longer be restored after a person was forgotten or the key was replaced, also when another device did it and this one has caught up. Restore what you want to undo first.

## Configuration

Settings → Pseudonymizer. Help comes first, then how copying behaves, the detection rules (patterns, salutations and greetings, signature blocks, header lines in the text, postal addresses, *Replace identification numbers without asking* and a *Pattern file* with your own patterns), the folders that runs leave out (*Leave out*), the import profiles (desktop only), the folder of the table and the status bar item. If a pattern file is set but missing, too large or not a valid file, *Pseudonymize this note*, runs, imports and the plugin API replace nothing until you fix it; only *Pseudonymize selection* still works. **A single invalid pattern in a valid file stops nothing:** it is left out, and what it should find stays in plain text without a notice. Look at the settings after every change, they list such patterns as *Not used*. Choose the folder of the table before you set up. Changing it later moves nothing, and it must not use a folder whose name starts with a dot.

`data.json` holds the settings and, for each import profile, a list of past imports (time, run ID and SHA-256 values of file content, source file name and target path), never a name, a value or a placeholder from your notes in plain text. **What you enter in the settings yourself stands there in plain text**, also if it contains a name: the folders under *Leave out*, the name, folders and template of an import profile, the folder of the table and the path of the pattern file. The hashes are not salted: whoever guesses a file name or a content exactly can confirm it. The exception list lives in the encrypted table.

## How it works

A note holds `Hello Person_k3x9m2ab7q_2, mail Person_k3x9m2ab7q_Mail` where you wrote `Hello Max, mail max@example.org` (the first spelling of a name carries no counter, each further one does). A placeholder has the form `<Person|Organisation>_<ten characters>`, optionally followed by a field (`Mail`, `Phone`, `Address`, `IBAN`, `Number`, or `Telefon`, `Adresse`, `Nummer` in a German vault) and a counter from 2 for a further spelling or value. A value that belongs to nobody starts with the field instead, for example `Phone_k3x9m2ab7q`. The identifier is pure random, so even with the key a forgotten name cannot be confirmed by trying.

The mapping is written by every device into its own file, and every device reads the union of all files it can open. Entries only get added; a forgetting mark wins against everything. The files are sealed with AES-256-GCM through WebCrypto, with a key that is turned forward on every forgetting. No cryptography is hand-rolled: the plugin uses the shared building blocks of the kit and no scheme of its own.

Finding is rule-based and runs locally: known values, patterns (mail address, phone number, and IBAN, German tax ID and pension insurance number with a valid check digit), salutations and greetings, signature blocks, header lines in the text and postal addresses (with low certainty). Overlapping hits are resolved: the longer one wins. Nothing is replaced in code (in backticks or a fenced block), in link targets (except `mailto:`), in URLs, in tags, in comments and in maths.

### Limits

Each of these is known and not hidden.

**What the finding misses or gets wrong**

- A third party in the middle of a sentence without a salutation ("the colleague Schmidt") is not reported and stays in plain text in an unattended import. You close the gap by looking at the text and marking the place.
- Further limits of the rules: initials ("J. R. Tolkien") are not names; lines with "To:", "Cc:" and "An:" are not headers; a street without a compound ending ("Am Markt 5") is not an address; a title the list does not know ("Dipl.-Ing.") ends a salutation; the salutation takes at most three words, so a noun behind a name is read as part of it. Each of these is a candidate you can still mark by hand.
- A number, phone number or IBAN that you marked by hand and that the rules do not recognize (for example a customer number `KD-4711`) is replaced only in the run in which you marked it; other notes and later runs neither find nor report it, so mark it there again. A known name that starts with a character other than a letter or a digit, or ends with one other than a letter, a digit or a full stop (for example `Yahoo!` or `Verein (Nord)`), is not found in a text either, and nothing reports it.
- Message IDs and attachments stay as listed above.
- A value in a wikilink target (`[[Max Mustermann]]`) stays as it is; the display text after `|` is replaced.
- `mailto:` links lead nowhere after the replacement: a mail address is also replaced in a `mailto:` target and in an autolink.

**Where the plain text is not shown, and where it goes out**

- Properties, Bases, search, the file list, the graph and tab titles show placeholders. A Base over mail notes shows placeholders in the sender column.
- **Exports show placeholders, the screen shows plain text.** Plain text is drawn in a part of the page that copies of the page do not include. Everything that copies or serializes the rendered note gets placeholders, also while plain text is shown: Obsidian's own PDF export (measured on the desktop with Obsidian 1.15.1, also with embeds and a long note; content another plugin renders into the page only afterwards is not covered) and exporters such as EPUB, Paperize and Letterhead where they copy the rendered page. The plugin has no export of its own. What only displays the live page, such as chat bubbles, shows plain text, and so does the image export of a canvas, which captures the screen. Plugins that need plain names can ask for them with `restore` in the plugin API.
- **Find in the reading view matches placeholders, not plain names.** Ctrl/Cmd+F in the reading view finds `Person_…`, not the name shown in its place. Vault search shows placeholders as before.
- Copying from the editor in Live Preview: **without a selection, CodeMirror copies the whole line**, and that is the file text with placeholders, also with *What I see*. With a selection and *What I see*, every place is replaced one by one; unknown, forgotten and unreadable placeholders and everything in link and image targets (except `mailto:`), bare URLs, wikilink targets, comments, math and code normally stays a placeholder; the display text of a link and the text after `|` in a wikilink get the plain text (the places are worked out over the whole document, so code that starts before the selection counts).
- Dragging marked text out of the reading view is meant to follow the copy setting: placeholders by default, plain text only with *What I see*. The plugin sets the data of the drag like copying does, but that is **not measured in the real Obsidian yet**, so check what arrives.
- The runtime in very large notes is **not measured in the real Obsidian yet**.

**Names and notes**

- File names: placeholders in a file name can be found again only with a delimiter. For a known value the way back is not byte-identical: an underscore next to the replaced place comes back as a hyphen, and the value comes back as the table writes it (`Rechnung_Max_Mustermann.pdf` comes back as `Rechnung-Max Mustermann.pdf`). A mail address that was not known yet comes back byte for byte, because the word in front of it is part of the value. The extension is never read. Known values with a hyphen (`Hans-Peter Muster`, `max-muster@example.org`) are replaced as a whole in a file name too; a mail address that is not known yet is read greedily there: hyphens and underscores belong to its local part, so a word in front goes into the placeholder with it (`Rechnung-max@example.org.pdf` becomes one placeholder for `Rechnung-max@example.org`; replacing too much is the harmless mistake). A space, a bracket, a placeholder or another value in front (a known name, a phone number) ends the address; that value stays a value of its own. A known address, one from the mail header, one in `keep` and one on the exception list take precedence and replace only themselves, so with a known `max@example.org` the name `hans-max@example.org.pdf` keeps `hans-` in plain text. A phone number joined to the `@` only by hyphens or underscores (`030-1234567@example.com`) goes into the mail value as a whole; if you answer *keep here* for that address, the number stays with it, even when the table knows it. A placeholder right before an `@` (`Person_…_2@example.com.pdf`) and a second domain right behind the first (`x@example.com@example.org.pdf`) leave the domain behind them in plain text.
- "Keep here" hangs on the note path. Renaming the note loses it.
- Properties: a property whose value is not plain text or a flat list (block scalars, continuation lines, a list of objects, a comment in the value) is **left out and reported by name** in the notice, never rewritten; its lines stay byte-equal. **Neither looked at nor reported** by *Pseudonymize this note* are a property with nested properties below it and a property whose name contains anything other than the letters A to Z, digits, underscore, space, dot or hyphen (for example `Empfänger`), a value that starts only on the line below the property name, a list with an empty line or a comment before its first item, comment lines, and the property names themselves: check these by hand. The preview of a folder or vault run lists such notes under “Properties only partly covered”. The plugin only treats a property as plain when Obsidian's own reading (`parseYaml`) of the front matter block of the text being changed equals what the plugin read. Dates, times, booleans and `null` never go to the finding.
- A selection that touches a word character or already contains a placeholder is refused.

**Keys, devices and sync**

- **Replacing the key and a late sync:** other devices lock themselves through a closing file under the old chain. The file is written 64 stands above the highest stand the replacing device has read, so a device that had already turned forward by up to 64 stands because its sync was late still opens it with its own key and locks itself. Only a device further ahead than that cannot open the file and stays ready; entering its code on the replacing device is refused as soon as any closing file of that chain lies in the folder. This case is accepted and not closed.
- **Copy with plain text and the front matter:** plain text is put back only where the plugin would also replace it. In the front matter every property value is checked on its own: a value that is an address (`cover: https://…`) or code and the target of a wikilink keep the placeholder; the text after `|` in a wikilink becomes plain text. Keys at the start of a line and comment lines are never restored, continuation lines only if they start with a list marker.
- A removed device loses whatever only it knew if its file could not be read any more.
- Two devices that forget at the same time may need to turn forward once more; the plugin does that by itself.
- Obsidian Sync leaves files with the extension `.pseudo` out unless *Sync all other types* is on (see Requirements); with the setting on at both devices, the file arrived byte for byte (measured once, Mac to iPhone).
- On the phone the reading view shows plain text like the desktop, and *Pseudonymize this note* and its review window work (measured on an iPhone with Pseudonymizer 0.7.3). Live Preview with cursor and keyboard is **not measured there yet**. What the display needs was measured once on an iPhone (iOS 18.7, Obsidian 1.15.1): Obsidian's secret storage keeps the key across a restart of the app, and WebCrypto (AES-GCM, HKDF, HMAC, AES-KW, PBKDF2) is available and fast.
- On an iPhone the title and the close button (×) of the review window lie under the clock and the Dynamic Island (measured with Pseudonymizer 0.7.2, the layout is the same in 0.7.3). All other buttons are free: close the window with *Cancel*.
- If every device and every saved code are lost, the placeholders can never be turned back into names. The notes stay readable.

## Documentation

- [Documentation index](https://github.com/johannes-kaindl/pseudonymizer/blob/main/docs/README.md)

## License

Code: AGPL-3.0-or-later ([LICENSE](LICENSE)). Documentation: CC BY-SA 4.0 ([LICENSE-DOCS](LICENSE-DOCS)). Dual-license option: [LICENSING.md](LICENSING.md).
