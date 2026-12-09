<p align="center"><img src="assets/AppIcon.png" width="128" alt="Olaimark icon"></p>

<h1 align="center">Olaimark</h1>

<p align="center"><b>Private notes for Mac, in English and Tamil.</b><br>Saved as files in a folder you choose, synced by the service you already use, and encrypted with a key only you hold.</p>

<p align="center">
  <a href="https://github.com/satheez/olaimark/releases/latest"><b>Download for Mac</b></a> ·
  <a href="docs/GUIDE.md">User guide</a> ·
  <a href="docs/ENCRYPTION.md">How encryption works</a>
</p>

<p align="center">
  <a href="https://github.com/satheez/olaimark/releases/latest"><img src="https://img.shields.io/github/v/release/satheez/olaimark?label=version" alt="Latest version"></a>
  <a href="https://github.com/satheez/olaimark/actions/workflows/ci.yml"><img src="https://github.com/satheez/olaimark/actions/workflows/ci.yml/badge.svg" alt="Tests"></a>
  <img src="https://img.shields.io/badge/macOS-14%2B-informational" alt="macOS 14 or later">
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-blue" alt="MIT licence"></a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/dark.png">
  <img src="docs/images/light.png" alt="Olaimark with a note open, showing headings, checklists, numbered lists and Tamil text">
</picture>

ஓலை (olai) is the palm leaf that Tamil was written on for centuries.

> **Windows version coming soon.** It will open the same notes folder, so you'll be able to move between Mac and Windows with the same notes and the same key.

## Why Olaimark

- **Your notes stay yours.** Each note is a file in a folder you choose, not in someone else's database. There's no account, no tracking and no subscription.
- **Works with your cloud.** Keep the folder in iCloud Drive, Google Drive, Dropbox, OneDrive or any service that syncs a folder on your Mac. Olaimark has no server of its own.
- **Encrypted with a key only you hold.** Your sync service, or anyone who gets the files, sees only scrambled text. There's no reset and no back door.
- **English and Tamil, side by side.** Spelling is checked in both, and lists can be numbered ௧, ௨, ௩.
- **A clean editor.** You see formatted text, never Markdown symbols, but the files stay ordinary Markdown that other apps can read.
- **Organised your way.** Use tags with icons and colours, folders, favourites, saved searches, and links between notes.

## Features

**Writing**
- Headings, bold, italic, underline, strikethrough, highlight, code, links, quotes and dividers.
- Bulleted, numbered and checklists, nested as deep as you like. Sort a list A to Z, move lines up and down, and put ticked items last.
- Format as you type: `- ` makes a bullet, `1. ` a numbered list, `[] ` a checkbox and `# ` a heading.
- Saves by itself, half a second after you stop typing.

**Finding things**
- Search every note, with `#tag`, `is:starred`, `is:todo` and `-word` to leave words out.
- Press ⌘P to jump to any note, tag or folder.
- Type `[[` to link to another note. Each note shows what links to it.
- Starred, Untagged, Archived and Trash views, plus your own saved searches.

**Your notes**
- Syncs through iCloud Drive, Google Drive, Dropbox, OneDrive or any other folder sync. Changes from your other computers appear by themselves.
- Opens any folder that already has `.md` or `.txt` files, subfolders included.
- Imports from Standard Notes, with tags, dates, stars and pins.
- If a note changes on two computers at once, both versions are kept.
- Light and dark themes, six accent colours and four fonts.

<table>
  <tr>
    <td width="50%"><img src="docs/images/quick-open.png" alt="Go to anything with Command-P"><br><sub>Jump to any note, tag or folder with ⌘P.</sub></td>
    <td width="50%"><img src="docs/images/tags.png" alt="Notes with the tag home"><br><sub>Tags with icons and colours, and folders.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/security.png" alt="Security settings"><br><sub>Encryption, and a lock if you want one.</sub></td>
    <td width="50%"><img src="docs/images/settings.png" alt="Appearance settings in dark mode"><br><sub>Themes, colours, fonts and text size.</sub></td>
  </tr>
</table>

## Install

Olaimark needs macOS 14 Sonoma or later, on Apple silicon or Intel.

1. Download **Olaimark-x.y.z.zip** from the [latest release](https://github.com/satheez/olaimark/releases/latest) and open it.
2. Drag **Olaimark** into your **Applications** folder.
3. Open it. The first time, macOS stops it, as explained below.

### The first time you open it

Olaimark is free, so it isn't registered with Apple's paid developer program. macOS therefore can't check it, and blocks it the first time. To allow it:

1. Open Olaimark. When macOS says it couldn't verify it, click **Done**.
2. Open **System Settings** > **Privacy & Security**.
3. Scroll down to the message about Olaimark and click **Open Anyway**. Then confirm with your Mac's password.

You only do this once. On macOS 14, you can instead Control-click Olaimark in Applications, choose **Open**, then **Open** again.

<details>
<summary>If macOS says Olaimark "is damaged"</summary>

This happens to some downloaded apps that aren't registered with Apple. The app isn't damaged. Open Terminal and run:

```bash
xattr -dr com.apple.quarantine /Applications/Olaimark.app
```

Then open Olaimark again.
</details>

Each release lists a SHA-256 checksum, so you can check that the download wasn't changed. You can also build Olaimark from the source code yourself: see [Building from source](#building-from-source).

## Getting started

1. **Choose a folder for your notes.** For your notes to sync between computers, choose a folder inside iCloud Drive, Google Drive, Dropbox or OneDrive, with that service's app installed. Any other service that syncs a folder works too.
2. **Encrypt your notes.** Olaimark offers this the first time. It makes a key: save it in your password manager, or write it down. Then choose whether Olaimark should ask for the key each time it opens.
3. **Write.** Press ⌘N for a new note. Everything saves by itself.

The [user guide](docs/GUIDE.md) explains the rest.

## Encryption, in short

| | Lock off | Lock on |
|---|---|---|
| Files in your cloud folder | Encrypted | Encrypted |
| Where the key is kept | Your Mac's Keychain | Nowhere. You type it in |
| Opening Olaimark | Your notes just open | It asks for your key |
| Locks by itself | No | After 5 minutes unused (you can change this), on sleep and on quit |

**To get your notes back** on another Mac or after a reinstall: install Olaimark, choose the same folder and enter your key.

**Keep two copies of your key.** Nobody can reset it, including the person who made Olaimark. [How encryption works](docs/ENCRYPTION.md) explains what is protected and what isn't.

## How notes are stored

- Each note is one file named after its title, and subfolders are ordinary folders.
- Formatted notes are Markdown (`.md`); plain ones are `.txt`. With encryption on, notes are `.olai` files with random names instead.
- Tags, pins, stars, Archive and Trash are written at the top of each note's own file, so they sync with it.
- Opening a note never changes its file. Editing rewrites only the paragraphs you touched.
- Tables, HTML and maths from other Markdown apps are shown as source text and kept as they are.

Settings, your own spelling words and the Tamil dictionary stay on your Mac, in `~/Library/Application Support/Olaimark`.

## Building from source

You need macOS 14 or later and Apple's Command Line Tools (`xcode-select --install`).

```bash
git clone https://github.com/satheez/olaimark.git
cd olaimark
mac/scripts/build-app.sh --install
```

Or double-click **Install Olaimark.command** in the `mac` folder. Before it installs anything, the build checks encryption and saving on your Mac. [CONTRIBUTING.md](CONTRIBUTING.md) explains how the project fits together, including the shared code that the Windows version will use.

## Help and feedback

- Found a bug or have an idea? [Open an issue](https://github.com/satheez/olaimark/issues/new/choose).
- Found a security problem? Please report it privately, as [SECURITY.md](SECURITY.md) explains.

## Licence

MIT, see [LICENSE](LICENSE). Icons are from [Lucide](https://lucide.dev); see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
