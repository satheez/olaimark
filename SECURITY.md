# Security

Olaimark encrypts notes, so security problems matter. Thank you for taking the time to report one.

## Reporting a problem

Please **don't** open a public issue. Instead, report it privately: go to the **Security** tab of this repository and click **Report a vulnerability**.

Include what you found, how to reproduce it, and which version of Olaimark and macOS you used. You'll get a reply within a week. Once a fix is released, you'll be credited in the release notes, unless you'd rather not be.

**Never send your key, or notes you care about.** Nobody working on Olaimark needs them, and nobody will ask for them.

## What counts

- Reading or changing an encrypted note without the key.
- The key, or readable note text, being written to disk with the lock on, or left in the app after it has locked.
- Getting round the lock or the key prompts in Settings.
- A note's contents running as code in the app.
- Anything that sends note contents off the Mac.

These are known limits, not vulnerabilities, so they aren't in scope:

- With the lock off, someone using your signed-in Mac can open your notes. The [encryption guide](docs/ENCRYPTION.md) explains this.
- Harmful software already running on your Mac.
- File names, folder names, dates and approximate sizes are visible.
- macOS warns about the app because it isn't registered with Apple.

## Supported versions

Only the latest release gets security fixes.

## How encryption works

[docs/ENCRYPTION.md](docs/ENCRYPTION.md) describes the file format and the key in full, so that anyone can check it. `scripts/open-locked-note.mjs` is a second, independent implementation of it, written in JavaScript.
