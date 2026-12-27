# Changelog

## 3.5.0 – 27 December 2026

- **Tables you can edit.** A table shows as a grid: click a cell and type. Tab moves to the next cell and adds a row at the end; Enter goes down. The **⋯** button at the table's corner adds or deletes rows and columns and aligns a column. Insert one with the table button in the bar, **Format > Table** or ⌥⌘T (Ctrl+Alt+T on Windows). Tables are still ordinary Markdown in the file, lined up so they read well in any editor.
- **Pictures in notes.** Paste a picture, drop one on the note, or use the picture button, **Format > Picture…** or ⌥⌘I (Ctrl+Alt+I). Pictures are kept in a hidden `.attachments` folder in your notes folder, so they sync with the notes. In an encrypted note, its pictures are encrypted too. Big photos are made smaller. Click a picture to describe it or delete it. Pictures already in your Markdown files, like `![](images/plan.png)`, show too. Pictures from the web are never loaded.
- **Note history.** Olaimark keeps the version of a note from before each spell of editing, at most one every ten minutes, and up to 60 versions. Choose **History…** in a note's menu to read earlier versions, copy from one or put one back. Putting one back keeps what the note said before, too. History is kept in your notes folder, so it syncs, and it's encrypted with the note. It follows the note when you rename or move it.
- **Export** now includes the pictures in a note, readable, in an `attachments` folder of the zip.

## 3.4.0 – 13 December 2026

- **Put folders in your own order:** drag a folder near the top or bottom edge of another folder, and a line shows where it goes. Dropping it on the middle of a folder still puts it inside. **Sort these folders A to Z** in a folder's menu goes back to A to Z.
- **Folder order, icons and colours now sync.** They're kept in a small hidden file, `.olaimark.json`, at the top of your notes folder, so every computer and both the Mac and Windows apps show the same folders. Icons and colours set in 3.3.0 move there by themselves.

## 3.3.0 – 13 December 2026

- **New folders** go inside the selected folder. To make one at the top level, click an empty part of the sidebar first: that unselects the folder. This replaces the folder picker in 3.2.0.
- **Folder icons and colours:** right-click a folder and choose **Icon and colour…**, as for tags.
- Dragging is now also tested in WebKit, the engine the Mac app uses.

## 3.2.0 – 13 December 2026

- **Read only:** make any note read only from its menu, or with ⇧⌘R (Ctrl+Shift+R on Windows). It can be read, selected and copied, but not changed until you make it writable again. No key is needed, and the setting travels with the note to your other computers.
- **Export:** export a note as a Markdown file, or a folder or all your notes as a zip that keeps your folders. Encrypted notes are exported readable, after Olaimark asks. Use the note's menu, a folder's menu, **All notes**' menu, or ⇧⌘E (Ctrl+Shift+E) for the open note.
- **Dragging:** drag notes and folders in the sidebar on both Mac and Windows. Drop a folder on another folder to put it inside, or on the **Folders** heading to move it to the top. Folders also have **Move to…** in their menu.
- **New folders** go at the top level unless you pick another place in the dialog. Before, a new folder always went inside the folder that was open.
- Opening another folder, tag or list now shows its top note, or an empty page if it has none, instead of the note from before.

## 3.1.0 – 9 December 2026

- **Windows:** Olaimark for Windows 10 and 11, on Intel, AMD and Arm PCs. It opens the same notes folder and the same encrypted notes with the same key. The key is kept in Windows Credential Manager while the lock is off.
- The interface uses each system's own words, such as File Explorer and the Recycle Bin on Windows.

## 3.0.0 – 9 December 2026

The first public release.

**Writing**
- An editor that shows formatting, not Markdown symbols, and saves ordinary Markdown files.
- Headings, bold, italic, underline, strikethrough, highlight, code, links, quotes and dividers.
- Bulleted, numbered and checklists, nested as deep as you like. Sort, reverse and reorder them, and number them 1, a, i or ௧, ௨, ௩.
- Format as you type, and paste from web pages with formatting kept.
- Saves by itself. If a note changes in two places at once, both versions are kept.
- Works with any service that syncs a folder: iCloud Drive, Google Drive, Dropbox, OneDrive and others.

**Organising**
- Tags with icons and colours, folders, Favourites, Starred, Untagged, Archived and Trash.
- Search with `#tag`, `is:starred`, `is:todo` and `-word`, and saved searches as views.
- Links between notes with `[[`, and a list of the notes that link to each one.
- Go to anything with ⌘P.
- Import from Standard Notes, with tags, dates, stars and pins.

**Encryption and the lock**
- Encrypts every note with AES-256, using a key only you hold. Titles and tags are encrypted too.
- An optional lock that asks for the key when the app opens, after a set time unused (5 minutes at first), on sleep and with ⌘L.
- With the lock off, the key is kept in the Mac's Keychain, so notes open by themselves.
- Turning the lock on or off, and stopping encryption, all need the key.

**Languages**
- Spelling in English, using the Mac's own dictionary, and in Tamil, with a free dictionary you can download.

**Coming next:** a Windows version that opens the same notes folder.
