# Security Policy

## Supported Versions

Security updates are provided for the most recently released version only.

## Reporting a Vulnerability

Please do **not** report security vulnerabilities through public issues. Report them privately by email to **code@jkaindl.de** (PGP-encrypted mail is welcome). You will receive a prompt acknowledgement and updates as the fix progresses.

## Data Handling / Scope

Pseudonymizer works locally, with the exceptions named here:

- **Note text goes over the network only for the optional model check.** Off by default. When you turn it on, the text, the text properties and the file names of notes are sent with placeholders over HTTP to a language model on this computer (loopback addresses only, redirects to another origin are refused, desktop only). Names the plugin does not know yet, and values you chose to keep, are in plain text in it. A local server that forwards requests itself cannot be detected.
- **Requests without note text.** While the model settings are shown, even with the check off, and before a check starts, the plugin may ask the endpoint in use directly for the type of the server; the settings also ask for its loaded models. That endpoint can be on another computer. The request holds the API key if the endpoint has one, and it follows redirects. The endpoint and model choice asks the LLM Endpoint Manager, which may contact the servers configured there.
- **Contacts.** Saving a contact from the review window hands its values in plain text to Calendar & Contact Notes, which sends them to your address book provider.
- **No telemetry, no analytics, no remote logging.**
- **Changes notes** of the vault only when you start an action: pseudonymizing a selection, a note, a folder or the whole vault (which can also rename files), restoring such a run, or importing files. The one exception is the setting *Replace identification numbers without asking* (off by default): while it is on, a number you finish typing is replaced in the note you are editing. Reading view and Live Preview show the plain text without changing the file.
- **Outside the vault** (desktop only) it reads the files that lie directly in a source folder named in an import profile. It never writes there.
- **Stores** its settings (`data.json`, never a name or a value from your notes), an encrypted table in a folder of the vault and, for folder, vault and import runs, sealed copies of the previous state in its plugin folder. The key stays in the secret storage of your Obsidian profile.
- **Cryptography** uses WebCrypto (AES-256-GCM, HKDF-SHA-256) through the shared building blocks of obsidian-kit; the plugin has no scheme of its own.

If you have questions about the plugin's data handling beyond what is described here, the same private contact applies.
