<p align="center"><img src="assets/AppIcon.png" width="128" alt="Olaimark icon"></p>

<h1 align="center">Olaimark</h1>

<p align="center"><b>Private notes for Mac and Windows, in English and Tamil.</b><br>Saved as files in a folder you choose, synced by the service you already use, and encrypted with a key only you hold.</p>

<p align="center">
  Website: <a href="https://satheez.dev/apps/olaimark/">https://satheez.dev/apps/olaimark/</a>
</p>

<p align="center">
  <a href="#on-a-mac"><b>Download for Mac</b></a> ·
  <a href="#on-windows"><b>Download for Windows</b></a> ·
  <a href="docs/GUIDE.md">User guide</a> ·
  <a href="docs/ENCRYPTION.md">How encryption works</a>
</p>

<p align="center">
  <a href="https://github.com/satheez/olaimark/releases/latest"><img src="https://img.shields.io/github/v/release/satheez/olaimark?label=version" alt="Latest version"></a>
  <a href="https://github.com/satheez/olaimark/actions/workflows/ci.yml"><img src="https://github.com/satheez/olaimark/actions/workflows/ci.yml/badge.svg" alt="Tests"></a>
  <img src="https://img.shields.io/badge/macOS-14%2B-informational" alt="macOS 14 or later">
  <img src="https://img.shields.io/badge/Windows-10%20%7C%2011-informational" alt="Windows 10 or 11">
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-blue" alt="MIT licence"></a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/dark.png">
  <img src="docs/images/light.png" alt="Olaimark with a note open, showing headings, checklists, numbered lists and Tamil text">
</picture>

ஓலை (olai) is the palm leaf that Tamil was written on for centuries.

> **Mac and Windows, one set of notes.** Both open the same folder and the same encrypted notes with the same key, so you can switch between them freely. The Windows version is new: [tell us](https://github.com/satheez/olaimark/issues/new/choose) if anything doesn't work.

## Why Olaimark

- **Your notes stay yours.** Each note is a file in a folder you choose, not in someone else's database. There's no account, no tracking and no subscription.
- **Works with your cloud.** Keep the folder in iCloud Drive, Google Drive, Dropbox, OneDrive or any service that syncs a folder on your computer. Olaimark has no server of its own.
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

Download from the [latest release](https://github.com/satheez/olaimark/releases/latest). Pick the file for your computer:

| Computer | File |
|---|---|
| Mac, Apple silicon or Intel (macOS 14 Sonoma or later) | `Olaimark-x.y.z.zip` |
| Windows 10 or 11, most PCs (Intel or AMD) | `Olaimark-x.y.z-windows-x64.zip` |
| Windows 11 on Arm (Surface Pro X, Snapdragon laptops) | `Olaimark-x.y.z-windows-arm64.zip` |

### On a Mac

1. Download **Olaimark-x.y.z.zip** and open it.
2. Drag **Olaimark** into your **Applications** folder.
3. Open it. The first time, macOS stops it, as explained below.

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

### On Windows

1. Download **Olaimark-x.y.z-windows-x64.zip**, or **-arm64** for an Arm PC.
2. Right-click the file, choose **Extract All…**, and extract it somewhere to keep, such as your **Documents** folder. Don't run Olaimark from inside the zip.
3. In the extracted **Olaimark** folder, open **Olaimark.exe**.
4. The first time, Windows says it protected your PC, because Olaimark isn't signed with a paid certificate. Click **More info**, then **Run anyway**. You only do this once.
5. To find it easily later, right-click **Olaimark.exe** and choose **Pin to Start** or **Pin to taskbar**.

Keep the **web** folder next to Olaimark.exe: it holds the app's interface.

Olaimark uses the Microsoft Edge WebView2 Runtime, which Windows 11 and up-to-date Windows 10 PCs already have. If it's missing, Olaimark offers to open Microsoft's download page.

To update, extract the new version over the old folder. Your notes and settings aren't inside it, so they stay as they are.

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
| Where the key is kept | The Mac's Keychain, or Windows Credential Manager | Nowhere. You type it in |
| Opening Olaimark | Your notes just open | It asks for your key |
| Locks by itself | No | After 5 minutes unused (you can change this), on sleep and on quit |

**To get your notes back** on another computer, Mac or Windows, or after a reinstall: install Olaimark, choose the same folder and enter your key.

**Keep two copies of your key.** Nobody can reset it, including the person who made Olaimark. [How encryption works](docs/ENCRYPTION.md) explains what is protected and what isn't.

## How notes are stored

- Each note is one file named after its title, and subfolders are ordinary folders.
- Formatted notes are Markdown (`.md`); plain ones are `.txt`. With encryption on, notes are `.olai` files with random names instead.
- Tags, pins, stars, Archive and Trash are written at the top of each note's own file, so they sync with it.
- Opening a note never changes its file. Editing rewrites only the paragraphs you touched.
- Tables, HTML and maths from other Markdown apps are shown as source text and kept as they are.

Settings, your own spelling words and the Tamil dictionary stay on your computer: in `~/Library/Application Support/Olaimark` on a Mac, and in `%APPDATA%\Olaimark` on Windows.

## Building from source

```bash
git clone https://github.com/satheez/olaimark.git
cd olaimark
```

**Mac:** you need macOS 14 or later and Apple's Command Line Tools (`xcode-select --install`). Run `mac/scripts/build-app.sh --install`, or double-click **Install Olaimark.command** in the `mac` folder.

**Windows:** you need the [.NET 10 SDK](https://dotnet.microsoft.com/download). In PowerShell, run `./windows/build.ps1`. The app is then in `windows/out/x64`.

Before building the app, both check encryption and saving on your computer. [CONTRIBUTING.md](CONTRIBUTING.md) explains how the project fits together.

## Help and feedback

- Found a bug or have an idea? [Open an issue](https://github.com/satheez/olaimark/issues/new/choose).
- Found a security problem? Please report it privately, as [SECURITY.md](SECURITY.md) explains.

## Licence

MIT, see [LICENSE](LICENSE). Icons are from [Lucide](https://lucide.dev); see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
