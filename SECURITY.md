# Security Policy

## Supported Versions

Security updates are provided for the most recently released version only.

## Reporting a Vulnerability

Please do **not** report security vulnerabilities through public issues. Report them privately by email to **code@jkaindl.de** (PGP-encrypted mail is welcome). You will receive a prompt acknowledgement and updates as the fix progresses.

## Data Handling / Scope

Pseudonymizer works locally, with the exceptions named here:

- **Note text goes over the network only for the optional model check.** Off by default. When you turn it on, the text, the text properties and the file names of notes and import files are sent with placeholders over HTTP to a language model on this computer (loopback addresses only, redirects to another origin are refused, desktop only). Whatever the plugin has not replaced, such as names it does not know yet or values you chose to keep, is in plain text in it. A local server that forwards requests itself cannot be detected.
- **Requests without note text.** While the plugin's settings are open, even with the check off, and during a check, the plugin may ask the endpoint in use directly for the type of the server and the models it has loaded. It asks only an endpoint on this computer, follows no redirect to another server or port, and on the phone it does not ask at all. The request holds the model name and the API key if they are set for the endpoint. Endpoint and model come from the LLM Endpoint Manager, which may contact the servers configured there, including servers on other computers.
- **Contacts.** Saving a contact from the review window hands its values in plain text to Calendar & Contact Notes, which sends them to your address book provider and, unless you pseudonymize that address book there, also writes them into a contact note in your vault.
- **No telemetry, no analytics, no remote logging.**
- **Changes notes** of the vault only when you start an action: pseudonymizing a selection, a note, a folder or the whole vault (which can also rename files), restoring such a run, or importing files. The one exception is the setting *Replace identification numbers without asking* (off by default): while it is on, the identification numbers in the note you are editing are replaced shortly after you type, including those that were already there. Reading view and Live Preview show the plain text without changing the file.
- **Outside the vault** (desktop only) it reads the files that lie directly in a source folder named in an import profile. It never writes there.
- **Stores** its settings and, per import profile, SHA-256 fingerprints of the name, the content and the target of each imported file (`data.json`; never a name or a value from your notes in plain text, but someone who guesses the exact file name or content can confirm it, and what you enter in the settings, such as folder names, stands there as you typed it), an encrypted table in a folder of the vault and, for folder, vault and import runs, sealed copies of the previous state in its plugin folder. The key stays in the secret storage of your Obsidian profile.
- **Cryptography** uses WebCrypto (AES-256-GCM, HKDF-SHA-256) through the shared building blocks of obsidian-kit; the plugin has no scheme of its own.

If you have questions about the plugin's data handling beyond what is described here, the same private contact applies.
