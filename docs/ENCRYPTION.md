# How encryption and the lock work

<img src="images/security.png" alt="Security settings" width="720">

There is one secret, your key. Olaimark makes it and shows it to you once. There is no password reset, recovery key or master key, so without it an encrypted note can't be opened.

## Two separate things

**Encryption** protects the files. Once it's on, every note is encrypted before it's saved, whether or not the app is locked.

**The lock** decides whether this Mac keeps the key:

| | Lock off | Lock on |
|---|---|---|
| The key | On a Mac, in the login Keychain. On Windows, in Windows Credential Manager. And in memory while the app is open | In memory only, until the app locks |
| Opening Olaimark | Your notes just open | It asks for your key |
| Files in your cloud folder, on a stolen disk | Scrambled | Scrambled |
| Someone using your Mac while you're signed in | Can open your notes in Olaimark | Can't, once it has locked |

With the lock on, the app locks with Command-L, after the time set in Settings (5 minutes at first), when the Mac sleeps or its screen locks, and when you quit.

Turning the lock on needs the key, because the Mac's own copy is then deleted and yours is the only one left. Turning it off needs the key too, so that someone at an open Mac can't do it.

On Windows, the copy in Windows Credential Manager is stored for that PC only and doesn't roam with your account. Any program running as you could read it there, so turn the lock on if other software or other people use your Windows account.

The Keychain copy stays on that Mac; it isn't marked for iCloud. macOS ties it to the exact version of the app, so after an update it may ask for your login password once. Choose Always Allow. If it refuses, enter your key in Olaimark instead.

## The lock screen

<img src="images/locked.png" alt="Olaimark is locked" width="720">

While Olaimark is locked, nothing from your notes is left on the screen or in the app's memory, not even the title of the last note.

## Getting your notes back

On another Mac, or after a reinstall: install Olaimark, choose the same folder, enter your key. Nothing else is needed. Without Olaimark, see the end of this page.

If you lose your copy of the key while the lock is off, use Change key in Settings on that Mac to get a new one. If the lock is on, or the Mac is gone too, the notes can't be opened.

"Stop encrypting" in Settings turns every note back into an ordinary file. The encrypted files go to the Mac's Trash.

## What is protected

| Hidden | Not hidden |
|---|---|
| The text, title, tags, stars and other marks | That a note exists, and roughly how long it is |
| The note's creation date, as Olaimark shows it | When the file was last changed |
| | The names of folders |

Encryption can't protect against harmful software running on your Mac, or against someone who has your key.

With the lock off, anyone who can use your Mac while you're signed in can open Olaimark and read your notes, just as they could open your email. Turn the lock on if other people use your Mac.

Encrypting a note deletes the readable file. Copies made earlier are out of Olaimark's reach: your sync service's own trash and version history, Time Machine, other backups.

Pictures in an encrypted note are encrypted the same way, in `.attachments` (their names end in `.olai`). A note's history, in `.olaimark/history`, is encrypted whenever the note is. When you turn encryption on or off, history is rewritten to match, and history left under a note's old name is emptied.

Folder names, their order, icons and colours aren't encrypted: folders are ordinary folders on your disk, and their order and looks are in `.olaimark.json` beside them.

**Export** makes readable copies on purpose: Olaimark asks first when encrypted notes are included, and the exported files aren't encrypted. Keep them somewhere safe, or delete them when you're done.

Files that other apps put in the folder stay as they are until you encrypt them. Olaimark marks them and offers to.

Tags you give an icon, colour or a place in Favourites, and words you add to the spelling list, are kept by name in Olaimark's settings on your Mac.

## The key

32 characters from `0123456789ABCDEFGHJKMNPQRSTVWXYZ`: 30 random ones (150 bits), then 2 that catch typing mistakes. Case, spaces and dashes don't matter. O is read as 0, and I and L as 1.

## The file

A `.olai` file has two lines:

    OLAIMARK-LOCKED-1 <key id, 16 hex digits> <salt, 32 hex digits>
    <Base64 of: 12-byte nonce, ciphertext, 16-byte tag>

- master = HKDF-SHA256(key, salt "olaimark", info "olaimark/v1/master", 32 bytes)
- key id = HKDF-SHA256(key, salt "olaimark", info "olaimark/v1/id", 8 bytes)
- note key = HKDF-SHA256(master, the file's salt, info "olaimark/v1/note", 32 bytes)
- AES-256-GCM with the note key. The first line is authenticated too, so changing it is noticed.

The salt is new every time a note is saved. Inside is JSON: `title`, `ext`, `created`, `text`, followed by spaces so that the length says less.

Each file stands alone. Losing or damaging one never affects another, and nothing but the key is needed to open it.

## Opening one without Olaimark

    node scripts/open-locked-note.mjs "path/to/note.olai"

It asks for your key and prints the note. It shares no code with the app.
