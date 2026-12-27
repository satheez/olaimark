# Olaimark user guide

- [Your notes folder](#your-notes-folder)
- [Writing](#writing)
- [Lists](#lists)
- [Organising notes](#organising-notes)
- [Finding notes](#finding-notes)
- [Spelling in English and Tamil](#spelling-in-english-and-tamil)
- [Encryption and the lock](#encryption-and-the-lock)
- [Moving from Standard Notes](#moving-from-standard-notes)
- [Settings](#settings)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Questions](#questions)

## Your notes folder

Olaimark keeps every note as a file in one folder you choose. It asks for it the first time you open the app. You can change it later in **Settings > Notes folder**.

- **To sync between computers**, choose a folder inside iCloud Drive, Google Drive, Dropbox or OneDrive, or any other service that syncs a folder on your Mac. Olaimark saves the files and the service uploads them. On your other Mac, choose the same folder.
- **To use notes you already have**, choose the folder they're in. Olaimark reads `.md` and `.txt` files, including those in subfolders.
- **To move your notes**, choose a new folder. Olaimark offers to copy your notes into it. The old folder stays as it is.

Notes save by themselves about half a second after you stop typing. **Saved** at the bottom of the window shows when that's done. Press ⌘S to save straight away.

If a note was changed on another computer while you were editing it here, Olaimark keeps both versions. The other one is saved beside it as "Title (other version …)".

## Writing

The large line at the top is the note's title, and also its file name. Below it, write as in any editor.

**Formatting.** Select text and use the bar at the top, the **Format** menu, or the shortcuts at the end of this guide: bold, italic, underline, strikethrough, highlight, code and links. The **Text** menu at the top left turns a line into a heading, a quote or a code block.

**Format as you type.** At the start of a line:

| Type | You get |
|---|---|
| `# `, `## `, `### ` | A heading |
| `- ` or `* ` | A bulleted list |
| `1. ` | A numbered list |
| `[] ` | A checkbox |
| `> ` | A quote |
| `---` | A divider |
| ` ``` ` | A code block |

`**bold**` becomes **bold** when you type its closing stars. To turn this off, go to **Settings > Writing**.

**Pasting.** Text pasted from web pages and other apps keeps its headings, lists and links. ⇧⌘V pastes plain text.

**Tables.** Click the table button in the bar, or press ⌥⌘T, for a new table. Click a cell and type. Tab moves to the next cell, and adds a row when you reach the end; Enter goes to the cell below; Escape leaves the table. The **⋯** at the table's corner adds and deletes rows and columns, aligns a column, or deletes the table. In the file, a table is ordinary Markdown, lined up so it reads well anywhere.

**Pictures.** Paste a picture, drop one onto the note, or click the picture button (⌥⌘I). Click a picture to give it a description, shown under it and read out by screen readers, or to delete it. Pictures are kept in a hidden `.attachments` folder in your notes folder, so they sync with your notes. Big photos are made smaller to keep syncing quick. Pictures from the web aren't loaded, so a note never contacts a website.

**Plain text notes.** A `.txt` note holds words only. To give it formatting, choose **Turn on formatting** from the note's **⋯** menu. To make every new note plain text, change the file type in **Settings > Notes folder**.

## Lists

- **Tab** indents an item and **⇧Tab** brings it back. Lists can go as deep as you like.
- **⌥↑** and **⌥↓** move the current line up or down.
- **⌘Return** ticks or unticks a checkbox.
- **Return** on an empty item moves it out one level. At the top level, it ends the list.
- **⇧Return** starts a new line inside the same item.

The arrow next to the list buttons on the toolbar has more: sort A to Z or Z to A, reverse a list, put checked items last, and start numbering from any number.

How numbers look is up to you, in **Settings > Writing**: 1, a, i by level, or 1, 2, 3, or a, b, c, or i, ii, iii, or Tamil numerals ௧, ௨, ௩. The file always keeps 1, 2, 3, so other apps read it correctly.

## Organising notes

<img src="images/tags.png" alt="The sidebar with tags and folders" width="720">

**Tags.** Click **Add tag** under a note's title. A note can have several. Right-click a tag in the sidebar to rename it, give it an icon and colour, or add it to Favourites.

**Folders.** Click **+** next to Folders in the sidebar. With a folder selected, the new folder goes inside it. To make one at the top level, first click an empty part of the sidebar, which unselects the folder. Right-click a folder and choose **Icon and colour…** to make it easier to spot. Folders are real folders on your disk.

**Folder order.** Folders are sorted A to Z until you arrange them. Drag a folder near the top or bottom edge of another folder; a line shows where it will go. Drop it on the middle of a folder to put it inside instead. To go back to A to Z, choose **Sort these folders A to Z** in a folder's menu. The order, icons and colours are kept in a hidden file, `.olaimark.json`, in your notes folder, so they sync to your other computers with the notes.

**Moving notes and folders.** Drag a note onto a folder, or use **Move to…** in its menu. Drag a folder onto another folder to put it inside, or onto the **Folders** heading to move it back to the top. Notes can also be dragged onto a tag, **Starred**, **Archived** or **Trash**.

**Read only.** Choose **Make read only** in a note's menu, so it can't be changed by accident. You can still read, select and copy it. Click **Make writable** above the note to edit it again. No key is needed; for privacy, use encryption instead.

**History.** Choose **History…** in a note's menu to see earlier versions. Olaimark keeps the version from before each spell of editing, at most one every ten minutes and up to 60 in all. Pick one to read it, **Copy** from it, or **Restore this version** to put it back; what the note said before is kept in History too. History is kept in a hidden `.olaimark` folder in your notes folder, so it syncs, and it follows the note when you rename or move it.

**Export.** Choose **Export…** in a note's menu for a Markdown file, **Export folder…** in a folder's menu, or **Export all notes…** in the menu of **All notes**. More than one note, or a note with pictures, is saved as a zip that keeps your folders, with pictures in an `attachments` folder. Exported files are ordinary text, even for encrypted notes, so keep them somewhere safe.

**Favourites.** Right-click a tag, folder or saved search and choose **Add to Favourites**, so it stays at the top of the sidebar.

**Pin, star and archive.** A pinned note stays at the top of its list. Stars put notes in **Starred**. Archived notes leave your lists but stay findable in **Archived**.

**Trash.** Deleted notes go to Olaimark's **Trash**, where you can put them back. Emptying the Trash moves the files to the Mac's Trash, or on Windows to the Recycle Bin.

**Links between notes.** Type `[[` and choose a note. Click the link to open it. At the bottom of each note is a list of the notes that link to it. If you rename a note, links to it follow.

**Grouping and sorting.** The button at the top of the notes list groups notes by date, folder, tag or first letter, and sorts them by date edited, date created or title.

## Finding notes

**Go to anything.** Press ⌘P and type a few letters of a note, tag or folder.

<img src="images/quick-open.png" alt="Go to anything" width="720">

**Search.** Press ⇧⌘F, or type in the box above the notes list. You can combine:

| Search | Finds |
|---|---|
| `garden pot` | Notes with both words |
| `#home` | Notes tagged home |
| `#"to do"` | A tag with a space in it |
| `is:starred` `is:pinned` | Starred or pinned notes |
| `is:todo` | Notes with an unticked checkbox |
| `-word` or `-#tag` | Leaves those out |

To keep a search, click the view button at the end of the search box. It then appears in the sidebar.

**Find in a note.** Press ⌘F. You can replace text there too.

## Spelling in English and Tamil

Words that look misspelled get a red underline. Right-click one to choose a suggestion, ignore it, or add it to your own words.

- **English** uses the Mac's own spelling checker. Choose British, American or another kind of English in **Settings > Spelling**.
- **Tamil** needs a dictionary. Click **Download** in **Settings > Spelling**. It's free and comes from Chromium's dictionary collection. Olaimark checks the file after downloading it, and nothing else is ever downloaded.

Each word is checked in the language it's written in, so English and Tamil can share a line.

## Encryption and the lock

Encryption turns your notes into scrambled text that only your key can open. The lock decides whether Olaimark asks for that key. They are separate: notes stay encrypted when the lock is off.

<img src="images/security.png" alt="Security settings" width="720">

**Turning encryption on.** Olaimark offers it the first time you open it, or use **Settings > Security > Encrypt**. It makes a key and shows it once. Save it in your password manager or write it down, then type it back to show your copy is right.

<img src="images/new-key.png" alt="A new key, shown once" width="720">

**Choosing the lock.**
- **Lock off:** your key is kept in your Mac's Keychain, and Olaimark opens by itself.
- **Lock on:** the key isn't kept anywhere. Olaimark asks for it when it opens, after 5 minutes unused, when the Mac sleeps, and when you press ⌘L. You can change the time.

Turning the lock on or off asks for your key. That way, nobody else at your Mac can change it.

**Getting your notes back.** On another Mac, or after reinstalling, install Olaimark, choose the same folder and enter your key.

**If you lose your key.** While the lock is off, the Mac still has it: use **Change key** to get a new key, and save that one. While the lock is on, or without this Mac, there is no way back. Keep a second copy.

**Stopping.** **Stop encrypting** turns every note back into an ordinary file. It asks for your key.

[How encryption works](ENCRYPTION.md) explains what is protected and how.

## Moving from Standard Notes

1. In Standard Notes, go to **Preferences > Backups** and download a **decrypted** backup. You get a ZIP file.
2. In Olaimark, go to **Settings > Notes folder > Import**, and choose the ZIP. The text file inside it works too.
3. With encryption on, the notes are encrypted as they're saved.

Tags, dates, stars, pins, archived notes and trashed notes come across. Attached files don't. Importing the same backup again skips notes that are already here.

**Delete the backup file afterwards.** Anyone can read it.

## Settings

Open Settings with ⌘, or the gear at the bottom of the sidebar.

| Page | What's there |
|---|---|
| Notes folder | Where notes are kept, file type, how soon to save, import |
| Appearance | Light or dark, accent colour, font, text size, line spacing, page width |
| Writing | Format as you type, how numbers look, the formatting bar, word count |
| Spelling | English variety, the Tamil dictionary, your own words |
| Security | Encryption, your key, the lock and when it locks |
| Notes list | Grouping, sorting, preview lines, subfolders |
| General | What opens at start, asking before deleting |
| Shortcuts | Every keyboard shortcut |

## Keyboard shortcuts

On Windows, use **Ctrl** for ⌘, **Alt** for ⌥ and **Shift** for ⇧. **Settings > Shortcuts** lists them as your computer shows them.

**Notes**

| | |
|---|---|
| New note | ⌘N |
| Go to anything | ⌘P |
| Search all notes | ⇧⌘F |
| Find in note | ⌘F |
| New folder | ⇧⌘N |
| Add a tag | ⇧⌘T |
| Star | ⇧⌘D |
| Archive | ⇧⌘A |
| Read only or writable | ⇧⌘R |
| Export the note | ⇧⌘E |
| Save now | ⌘S |
| Hide the sidebars | ⌘\ |
| Lock Olaimark | ⌘L |
| Settings | ⌘, |

**Text**

| | |
|---|---|
| Bold, italic, underline | ⌘B, ⌘I, ⌘U |
| Strikethrough | ⇧⌘X |
| Highlight | ⇧⌘H |
| Code | ⌘E |
| Link | ⌘K |
| Link to a note | type `[[` |
| Text, Heading 1 to 3 | ⌥⌘0, ⌥⌘1 to ⌥⌘3 |
| Insert a table | ⌥⌘T |
| Insert a picture | ⌥⌘I |
| Paste without formatting | ⇧⌘V |
| Bigger, smaller text | ⌘+, ⌘− |

**Lists**

| | |
|---|---|
| Numbered, bulleted, checklist | ⇧⌘7, ⇧⌘8, ⇧⌘9 |
| Tick or untick | ⌘Return |
| Indent, outdent | Tab, ⇧Tab |
| Move line up, down | ⌥↑, ⌥↓ |
| New line in the same item | ⇧Return |

## Questions

**Can other apps open my notes?** Ordinary notes, yes: any Markdown or text editor, such as Obsidian, iA Writer or TextEdit. Encrypted notes open only in Olaimark, or with `scripts/open-locked-note.mjs` and your key.

**Is anything sent to the internet?** No. Olaimark has no account, no server and no tracking. It only downloads the Tamil dictionary, and only when you ask. Your files sync through whichever service holds your folder.

**Which sync service is best?** Any of them works. Olaimark only reads and writes files in the folder. If notes take a while to appear on another computer, check that the service's app is running and that the folder is set to stay downloaded on that computer.

**Can I use it on Windows or a phone?** Yes on Windows 10 and 11: see [Install](../README.md#on-windows). It opens the same folder and the same encrypted notes as the Mac app. There's no phone app yet. Ordinary (unencrypted) notes can be read on a phone through your sync service's app, such as Files for iCloud Drive, Google Drive, Dropbox or OneDrive.

**Windows says it protected my PC. Is Olaimark safe?** Windows warns about apps that aren't signed with a paid certificate. Olaimark's code is open on GitHub, and every download is built there from that code. Click **More info**, then **Run anyway**.

**Why did macOS ask for my password after an update?** Olaimark keeps your key in the Keychain, and macOS asks once whether the new version may use it. Choose **Always Allow**.
