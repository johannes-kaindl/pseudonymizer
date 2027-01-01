# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html) (without a `v` prefix).

## [Unreleased]

## [0.8.1] — 2027-01-01

### Fixed

- A change to a property is no longer reported as done when you enter that property in *File properties* before it shows the new value; in that case the old value came back. The note then counts as written but not confirmed: a run over a folder or the vault and an import keep it in the list of notes to check and can take it back.
- If LLM Endpoint Manager answers in an unexpected form, the plugin reports that there is no usable endpoint instead of failing.

## [0.8.0] — 2026-12-30

### Added

- While "Replace identification numbers without asking" is on, the identification numbers in the note you are editing are replaced shortly after you type, including those that were already there; Undo brings them back. A number typed just before you switch or close the note is replaced as well. A number in the table row you are typing in is replaced once you leave the cell. If a number cannot be replaced after three tries, the plugin names the note.
- CLI command pseudonymizer:check-ids lists notes with identification numbers in plain text (path and count only).
- Create or extend a contact in Calendar & Contact Notes from a person in the review window, with preview and confirmation.
- Optional check of folder and vault runs and of imports with a local model (off by default, desktop only, every finding needs your decision, note text never follows a redirect to another server or port). If LLM Endpoint Manager offers model profiles, the profile of the model applies to this check. The plugin's own requests for the server type and the loaded models go only to an endpoint on this computer, also with the check off.
- Folder and vault runs suggest misspellings of names that are already in the table, marked *similar to …*. Each one needs your decision.
- Marks that only partly apply are listed in the import preview and can be removed.
- After a folder run or an import, a window lists the notes and files that are not done, with the reason. They keep their name, do not count as imported and come up again next time.

### Changed

- The key is now stored under an ID of its own for each vault. In Obsidian 1.15.1 for phones, two vaults with the plugin shared one entry. On an iPhone with Obsidian 1.16.2 each vault has its own; on Android this has not been measured. The plugin takes over the existing entry on its own; you do not have to enter the recovery code.
- If a value touches a letter or a digit, for example an IBAN with the BIC right behind it, a space is added next to the placeholder, so that the plugin finds it again. The preview and the result name these places. Other plugins that use Pseudonymizer get the space only if they ask for it. The space stays when the plain text is restored. Where a space would break something, for example in the property `tags`, the value stays and the place is named. In file names it is a hyphen.
- Text from an imported file always stays text in the note, your import template stays as it is. At rare places an invisible character is added; whoever copies such a passage copies it too. Files you imported with an earlier version are still recognized.

### Fixed

- **Pseudonymize this note** says when properties were only partly checked, and names the places where a known name, a number of your table or an open finding stays. A number written another way, such as `KD/4711` for `KD-4711`, can still go unnoticed.
- Your own patterns are also found between underscores used as emphasis.
- **Keep here** and **Always keep** also hold in file names and in the check for remaining places when the value is written with hyphens. In a file name with hyphens instead of spaces, a double name you keep is not recognised.
- IBANs, German tax IDs and pension insurance numbers written with hyphens or underscores are now detected. An IBAN written with hyphens gets the same placeholder as the same IBAN with spaces.
- Detection finds more: phone numbers in groups of two (`030 12 34 56`) or with a six-digit area code (`033056/75226`), and a phone number right behind an IBAN. A file number such as `202612/12345` is now taken for a phone number too. In text with written line breaks, such as JSON inside a note, a `\n` now separates two values.
- A name behind a tab, as in a forwarded mail, is replaced as a whole; until now the first name could stay. In a greeting to two people, the title of the second one is no longer taken for a name.
- Known names between underscores (`_Erika Muster_`) and names whose accented letters are stored as a base letter plus a mark are now replaced.
- A known name that starts or ends with another character than a letter or a digit, for example in quotation marks or with an addition in brackets, is now replaced in the text. If it has at least two words, it is also found without these characters. A single word such as `(Team)` is replaced only as it stands.
- A known name with a superscript number directly before or behind it, such as a footnote mark, is now replaced.
- A known name is now also replaced if the text or the file name has a typographic apostrophe or a non-breaking hyphen where the table has the plain one, or the other way round. Restoring gives back the characters as they were.
- A note that you are editing in a Canvas card or in the page preview is changed in that editor. Until now the card or preview could save its old text over the change shortly after, although success had been reported.
- In rare cases, for example on a new device or while the settings file was blocked, a changed setting could be lost or a settings file from another device overwritten without a notice.
- **Pseudonymize this note** and **Pseudonymize selection** no longer report that a change in a table is not confirmed only because Obsidian lined up the columns while saving.
- If the same note is open twice, for example in a second window, the view you are typing in is now saved first when the plugin writes. Until now an open table cell could close and what you typed afterwards was lost, or typed text appeared twice.
- If the disk no longer answers while a note is saved, the plugin now reports after at most half a minute that it was not saved. Until now it could wait without end.
- On the phone, the title and the close button of the review window no longer lie under the clock and the Dynamic Island.
- **Copy with plain text** now puts names only into visible text. Where that is not certain, the placeholder stays, and the message says how many stayed.
- In a file name with several mail addresses, one of them could stay as plain text. Each address is replaced now.
- Import no longer treats texts that differ only in a link to another note as already present.
- If a note is not saved as UTF-8, the message of **Pseudonymize this note** and **Pseudonymize selection** now names the note, the reason and what to do.
- A note whose last input cannot be saved is named in the preview of a folder run and left out. If that happens after the preview, the run stops before the first note is changed and says so.
- If another plugin changes a note at the very moment Pseudonymizer writes to it, the message no longer says that the note was not replaced. It says that the note was changed, but not as planned, and asks you to check it. Folder runs and imports list the note with this reason and do not count it as done.
- If the cursor is in the property to be replaced in the **File properties** view in the sidebar, nothing is written, and the message says what to do. Until now Obsidian saved the old value again when you left the field.
- Right after the start of Obsidian, other plugins are told to wait until the plugin has read its table. Until now it could count as not set up for a moment.
- If the settings file `data.json` cannot be read when Obsidian starts, the plugin does not start, and a notice says so, what you can do and what starting over with default settings would cost. Until now it went on with default settings and overwrote the file with the next change of a setting.
- If the key of a device is newer than the files in the vault, the view **Persons and devices** now names an older recovery code as the way out.

### Known limits

- If you keep typing without a pause while a name is being replaced, the plugin can report that nothing was replaced. The name is still there then; run the command again.
- If the same note is open in two windows and you type in tables in both, a table bar can get lost in rare cases when a name is replaced.
- **Copy with plain text**: in technical notes, for example with templates, HTML or formulas, more placeholders stay than before. Code that is only indented by four spaces counts as text.
- In an open canvas card, replacing text at the end of the line directly above a table can add an empty line before the table and report that the note could not be written, although the text was replaced.

**Before you go back to 0.7.3 or earlier:** If you replaced the key with 0.8.0, the older version is locked on that device until you enter the current recovery code.

## [0.7.3] — 2026-12-25

### Fixed

- Plain text could stay in a note although the plugin reported it as replaced. This affects every version since 0.1.0, in a note that was open while it was pseudonymized:
  - A value in the properties was replaced by a shorter placeholder while the cursor was at the start of the text. Obsidian dropped the change without a message.
  - The cursor was in the field of the property that was replaced, also when you ran the command from the command palette. When you left the field, Obsidian saved its old content again.
  - Obsidian could not save the note, for example because the disk was full.
  - The change could also be lost if you switched to another note right after the command, or if the same note was open in two panes.
- The plugin now waits until Obsidian has loaded the note, saves the change at once and reports success only when the placeholder is in the file. If the note cannot be saved, **Pseudonymize this note** and **Pseudonymize selection** say so and name the note.
- **Pseudonymize this note** and **Pseudonymize selection** no longer write to a note that is not saved as UTF-8. Until now they reported success, but every umlaut and other special character in the file was lost. The note now stays unchanged and still holds the plain text. The message is "The note could not be written." or, for a selection, "That did not work." Save the file as UTF-8 in another editor and run the command again. Folder and vault runs have always skipped such notes.
- Numbers at the start of a line could change in a note that was open in an editor while it was pseudonymized: "5. Oktober" followed by "24. Dezember" became "5. Oktober" followed by "6. Dezember", and the plugin reported success. Obsidian numbers such lines again after every change while **Settings → Editor → Smart lists** is on, which is the default. The numbers now stay as they are.

**What to do:** If you pseudonymized notes while they were open, run **Pseudonymize this note** on them once more, or **Pseudonymize folder** for many notes. A note without plain text stays as it is.

**Notes changed by 0.7.2 or earlier:** If a note has lines that start with a number and a full stop, for example dates, check these numbers. They may have changed if the note was open. The plugin does not repair them on its own:

- After a folder or vault run: run **Restore run** and choose the run. The window lists the note as "changed since"; tick it. The note is then exactly as it was before the run, with its plain text and without anything you changed in it since. Pseudonymize it again afterwards. This works as long as the run is still in the list and neither a person has been forgotten nor the key replaced since; after that the list shows the run as "No longer readable".
- After **Pseudonymize this note** or **Pseudonymize selection**: the old numbers are only in an earlier version of the note, for example in a backup or in the core plugin **File recovery**.

### Known limits

- A folder or vault run and an import count a note that could not be saved as an error, but do not name it. If a run reports errors, make sure that Obsidian can save, close your open notes and run it again. While such a note stays open, a second run does not count it as an error any more, although the file still holds the plain text.
- If the cursor is in the replaced property in the **File properties** view in the sidebar, Obsidian still saves the old value when you leave the field. Run the command with the cursor in the note.
- New in 0.7.3: if you keep typing in a table cell while the plugin replaces a name in that very cell, Obsidian closes the cell, and what you type is lost until you click into the note again. 0.7.2 kept what you typed, but could leave the name in place and still report success. The same loss happens, as in 0.7.2, if the plugin replaces names both above and below the cell. Click out of the table before you pseudonymize.
- If another plugin changes an open note at the very moment Pseudonymizer writes to it, the message can be wrong: it says "The note could not be written. It is unchanged" or, for a selection, "That did not work.", although the note was changed. Look into the note before you run the command again; Obsidian's Undo takes the change back.
- If a letter or a digit touches a replaced number or address without a space, for example an IBAN with the BIC right behind it, the plugin does not recognize the placeholder there: it neither shows nor restores the value. The value is not lost. Put a space next to the placeholder, and it works again.
- A known name that starts or ends with a character other than a letter, a digit or a full stop, for example a name in quotation marks or with an addition in brackets, is not found in a text.

## [0.7.2] — 2026-12-23

### Changed

- Requires Obsidian 1.16.2 or later.

### Fixed

- Docs: the security policy now names folder and vault runs, the import from a source folder outside the vault (read only) and the sealed run copies.

## [0.7.1] — 2026-12-22

### Changed

- README: install from Community plugins first; settings screenshot updated.

## [0.7.0] — 2026-12-22

### Added

- Phone numbers, IBANs and other numbers can be marked by hand in the import preview.

### Fixed

- Exporting a note to PDF no longer writes the revealed names into the file.
- A device follows a moved table folder safely, also when settings arrive before the files.
- Hand-marked values that could only partly be replaced are reported and never pass silently.
- Import hints (missing template, earlier companion files, short texts), translated run list, restore removes empty import folders, **Pseudonymize selection** works with the side panel focused.

### Changed

- **Pseudonymize vault** is now **Pseudonymize the whole vault**.

### Changed

- The plugin is built with obsidian-kit 0.161.2 and code-kit 0.131.1.

## [0.6.2] — 2026-12-18

### Changed

- Plain names are kept out of Obsidian's window snapshot without using Electron's IPC channel.
- Exports that copy the rendered note (Obsidian's PDF export among them) now show placeholders, also while plain text is switched on.
- Find in the reading view matches placeholders, not the names shown in their place.

## [0.6.1] — 2026-12-17

### Security

- Plain names no longer end up in Obsidian's window snapshot on disk (persons and exceptions view, revealed text in notes); if Obsidian changes how the snapshot is written, a notice warns once.

## [0.6.0] — 2026-12-17

### Added

- Import files from outside the vault with import profiles, reviewed before anything is written. New names can still be marked in the preview.
- IBAN, German tax ID and pension insurance number are recognized. A setting replaces them without asking, and two commands replace only these numbers in a folder or the vault.

### Changed

- New import profiles start with neutral English defaults; an empty heading appends the text to the end of the note.

## [0.5.0] — 2026-12-13

### Added

- Pseudonymize a whole folder or the vault: one review of all new findings, a preview, then writing, with a sealed run you can restore. New “Actions” tab in the Pseudonymizer view. A run that would rename files writes nothing unless Obsidian’s “Automatically update internal links” is on.

## [0.4.1] — 2026-12-10

### Security

- `pseudonymizer:status` no longer passes exception messages to the command line, where they could have contained protected plain text.

### Fixed

- A ``` line indented four or more columns beyond the text of its list item is no longer read as the start of a code block, so personal data after it can be found and replaced like other text.

### Changed

- Updated the shared building blocks (obsidian-kit 0.145.0, code-kit 0.120.0).

## [0.4.0] — 2026-12-06

### Changed

- The settings page is now an overview with sections (Copying, Detection rules, Storage, Appearance) and a help line on top. The status-bar switch is stored under a new name (`showStatusBar`); your old value is carried over when the plugin loads.
- Updated the shared building blocks (obsidian-kit 0.131.0, code-kit 0.109.0).
- The code of the plugin moved into the shared library (obsidian-kit, `src/apps/pseudonymizer/`); this repository vendors it. Nothing changes for you: the same commands, settings, table files, plugin API v1 and command line actions. Cryptography, the table and the revealing are the same code, only the import paths differ.

## [0.3.0] — 2026-12-05

### Added

- **Commands at Obsidian's command line interface** (Obsidian 1.12.2 or newer): `pseudonymizer:status` (state, switches, settings, counts) and `pseudonymizer:contains-placeholder` (does a note hold text in the form of a placeholder; reads no table). Both only read. No parameter takes plain text, and no answer holds a value, a placeholder or a key.

### Changed

- Updated the shared building blocks (obsidian-kit 0.126.0, code-kit 0.105.0).

## [0.2.1] — 2026-12-03

### Fixed

- **Settings, “Copying gives”: on phones both buttons of the switch are visible again.** Before, each button was stretched to the full width and the second one lay outside the switch, where it could not be seen or tapped. In a narrow settings column the buttons wrap into more rows.

### Changed

- Updated the shared building blocks (obsidian-kit 0.117.0; code-kit stays at 0.97.0).

## [0.2.0] — 2026-12-02

### Changed

- Obsidian 1.15.1 or newer is required now (before: 1.13.0). Older versions keep receiving 0.1.3.
- Updated the shared building blocks (obsidian-kit 0.116.0, code-kit 0.97.0); the stored files, the encryption and the behaviour of the plugin are unchanged.

## [0.1.3] — 2026-12-01

### Changed

- README: for a known value in a file name the way back is not byte-identical (separator and spelling of the table), and two rare address forms leave a domain in plain text; both are now named.
- Phone: each button of a two- or three-way switch (setup, review window) is now at least 44 px wide as well as tall (obsidian-kit 0.115.0); before, only the height was set. Device values, the language and the escaping of property names now come from the shared kit (obsidian-kit 0.115.0, code-kit 0.96.0); keys and behaviour are unchanged.

### Fixed

- File names: a phone number joined by hyphens or underscores to the `@` of a mail address (`030-1234567@example.com.pdf`) now goes into the mail placeholder as a whole. Before, the area code stayed in plain text.

## [0.1.2] — 2026-11-25

### Changed

- README and help: Obsidian Sync with *Sync all other types* turned on at both devices carries the `.pseudo` files byte for byte (measured from a Mac to an iPhone); the note "not measured yet" is gone.

## [0.1.1] — 2026-11-25

### Fixed

- Community store review: the bundled cryptography modules reached WebCrypto through `globalThis`, which the store scanner reports (medium) and which lowered the review to Satisfactory. They now use `crypto` directly, the same browser object; encryption, keys and files are unchanged (code-kit 0.91.1).
- A code block that opens inside a list item and is never closed now ends where the list item ends, as CommonMark reads it. Before, the text after it counted as code up to the end of the note or up to the next fence line outside the item: it was not pseudonymized, not shown as plain text in Live Preview and not restored when copying (code-kit 0.87.0 to 0.91.1).

## [0.1.0] — 2026-11-25

### Added

- Stable placeholders for persons and their data (mail address, phone number, address, IBAN); a value carries the identifier of a person only after you confirmed it belongs to them.
- Encrypted mapping in a folder of the vault, one file per device; the key lives in Obsidian's secret storage. Setup, recovery code, replacing the key and removing a device.
- Plain text in reading view and Live Preview without changing the file, switchable per device; commands "Copy with plain text" and "Copy with placeholders".
- Review window for new findings: replace, keep here, always keep.
- Commands to pseudonymize a selection or a whole note, including its text properties.
- Persons and exceptions: search, merge, detach a value, exception list, forget a person for good.
- Plugin API v1 (`status`, `transform`, `restore`, `containsPlaceholder`); `restore` takes the optional `skipAddressesAndCode` to leave placeholders in link targets, image URLs, bare URLs and code.
- File names (`transform` with `kind: "filename"`): the extension is never read; known values with a hyphen are replaced as a whole, and a mail address not known yet is read greedily, so a word in front of it goes into the placeholder with it (`Rechnung-max@example.org.pdf`). Known addresses, header addresses, `keep` and the exception list take precedence.
- Desktop and mobile: the phone shows plain text like the desktop (secret storage and WebCrypto measured on an iPhone). Setup tells you that Obsidian Sync needs *Sync all other types* on every device to carry the `.pseudo` files.
