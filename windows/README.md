# Olaimark for Windows

**Preview.** It uses the same interface as the Mac app (`../web`), opens the same notes folder, and reads the same encrypted notes with the same key. So you can use Olaimark on a Mac and a Windows PC with one folder in iCloud Drive, Google Drive, Dropbox or OneDrive.

Needs Windows 10 or 11, 64-bit (Intel/AMD or Arm), with the Microsoft Edge WebView2 Runtime. Windows 11 has it already, and so do most Windows 10 PCs.

## How it fits together

| | Mac | Windows |
|---|---|---|
| Window | `mac/Sources/Olaimark/AppDelegate.swift` | `Olaimark/MainForm.cs` (WinForms and WebView2) |
| Answers the interface | `Bridge.swift` | `Olaimark/Bridge.cs`, the same names |
| Notes folder | `NotesFolder.swift` | `Olaimark.Core/NotesFolder.cs` |
| Encryption | `Vault.swift` | `Olaimark.Core/Vault.cs`, the same format |
| Saved key, with the lock off | Keychain | Windows Credential Manager (`SavedKeys.cs`) |
| English spelling | macOS's checker | Windows' checker (`Spelling.cs`) |
| Deleted files go to | the Trash | the Recycle Bin |
| Checks | `OlaimarkCheck` | `Olaimark.Check` |

The interface finds out which app it's in from `web/src/host.js`, and words that differ, such as "Finder" and "File Explorer", come from `web/src/words.js`.

## Building

You need the .NET 10 SDK. From PowerShell:

```powershell
./windows/build.ps1
```

It runs the checks first, then builds `windows/out/x64/Olaimark.exe`, with the interface in `web` beside it. GitHub builds the same on every change, for x64 and Arm.

## Differences from the Mac app

- Deleting a folder or a note from the Trash moves it to the Recycle Bin, but can't be undone from Olaimark, because Windows doesn't say where it went. Restore it from the Recycle Bin instead.
- With the lock off, the key is in Windows Credential Manager. Any program running as you could read it there. Turn the lock on if that matters to you.
- There is no menu bar. Every command is in the app or has a keyboard shortcut.
