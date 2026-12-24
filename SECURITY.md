# Security Policy

## Supported Versions

Security updates are provided for the most recently released version only.

## Reporting a Vulnerability

Please do **not** report security vulnerabilities through public issues. Report them privately by email to **code@jkaindl.de** (PGP-encrypted mail is welcome). You will receive a prompt acknowledgement and updates as the fix progresses.

## Data Handling / Scope

Pseudonymizer is a fully local plugin:

- **Network only for the optional model check.** Off by default. When you turn it on, note text with placeholders is sent over HTTP to a language model on this computer (loopback addresses only, redirects to another origin are refused, desktop only). A local server that forwards requests itself cannot be detected. The plugin sends no other requests of its own; the endpoint and model choice in the settings asks the LLM Endpoint Manager, which may contact the servers configured there.
- **No telemetry, no analytics, no remote logging.**
- **Changes notes** of the vault only when you start an action: pseudonymizing a selection, a note, a folder or the whole vault (which can also rename files), restoring such a run, or importing files. Reading view and Live Preview show the plain text without changing the file.
- **Outside the vault** (desktop only) it reads the files that lie directly in a source folder named in an import profile. It never writes there.
- **Stores** its settings (`data.json`, never a name or a value from your notes), an encrypted table in a folder of the vault and, for folder, vault and import runs, sealed copies of the previous state in its plugin folder. The key stays in the secret storage of your Obsidian profile.
- **Cryptography** uses WebCrypto (AES-256-GCM, HKDF-SHA-256) through the shared building blocks of obsidian-kit; the plugin has no scheme of its own.

If you have questions about the plugin's data handling beyond what is described here, the same private contact applies.
