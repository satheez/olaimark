# Contributing to Olaimark

Thank you for helping. Bug reports, ideas, fixes and translations are all welcome.

- **Bugs and ideas:** [open an issue](../../issues/new/choose). Check first whether someone has already reported it.
- **Security problems:** please report them privately. See [SECURITY.md](SECURITY.md).
- **Code:** for anything bigger than a small fix, open an issue first so we can agree on the approach.

## How it fits together

Most of Olaimark is shared between platforms. Each platform adds a small app around it: a window, menus, file access and a safe place for the key.

```
web/          the interface and editor, in plain JavaScript, shared by every platform
  src/          the code
    model.js      the note as data, and every edit to it
    markdown.js   files in and out
    editor.js     the editing surface
    library.js    the folder, saving, search, grouping
    locking.js    encryption and the lock
    spell.js      spelling, with hunspell.js for Tamil
  test/         unit tests
  dev/          a browser preview with sample notes, and interface tests
  dist/         the built interface, one file that every app loads
mac/          the Mac app, in Swift
  Sources/OlaimarkCore    the notes folder, encryption, the Keychain
  Sources/OlaimarkCheck   checks those on a Mac before every install
  Sources/Olaimark        window, menus, folder watching, spelling
  scripts/build-app.sh    builds Olaimark.app
windows/      the Windows app, in C# with WebView2 (preview): see windows/README.md
assets/       the logo and icon
scripts/      tools for both: open-locked-note.mjs opens an encrypted note without the app
docs/         the guides and their pictures
```

The interface asks the app for things by name, such as `read`, `write` or `seal`. On the Mac, `mac/Sources/Olaimark/Bridge.swift` answers. `web/dev/memory-host.js` answers in an ordinary browser, which is how the interface is tested. A new platform answers the same names, and encrypts in the format described in [docs/ENCRYPTION.md](docs/ENCRYPTION.md).

## Building

**The interface** needs Node.js 22 or later. After changing anything in `web/src`, rebuild it and commit `web/dist/index.html` too, so the apps can be built without Node:

```bash
cd web
npm install
npm test
npm run build
```

**The Mac app** needs macOS 14 or later and Apple's Command Line Tools (`xcode-select --install`):

```bash
mac/scripts/build-app.sh            # mac/build/Olaimark.app
mac/scripts/build-app.sh --install  # and copy it to /Applications
```

## Testing

- `cd web && npm test` runs the unit tests.
- `cd mac && swift run OlaimarkCheck` checks encryption, the Keychain and saving on your Mac.
- The interface tests run the real interface in Chromium, on sample notes. They need Python 3 and Playwright (`pip install playwright && playwright install chromium`):

```bash
cd web
node build.mjs --dev
python3 dev/e2e.py
python3 dev/e2e_org.py
python3 dev/e2e_lock.py
```

`python3 dev/readme-shots.py` remakes the pictures in `docs/images`, from the sample notes only.

GitHub runs all of these on every pull request.

## Style

- Write for people who aren't technical. Use plain, short sentences, and name things as the person sees them.
- Keep the files readable by other apps. Don't add anything to a note's file that the person didn't ask for.
- Encryption code changes need a test, and a matching change to `scripts/open-locked-note.mjs` and `docs/ENCRYPTION.md`.

## Making a release

1. Update the version in `mac/Resources/Info.plist`: `CFBundleShortVersionString` (for example 3.2.0) and `CFBundleVersion` (add 1). Put the same version in `windows/Directory.Build.props`.
2. Add a section for it at the top of `CHANGELOG.md`.
3. Commit, then tag and push:

```bash
git tag v3.1.0
git push origin main v3.1.0
```

GitHub then builds the Mac app for Apple silicon and Intel, runs every check, and publishes the release with the zip, its checksum and the notes from the changelog. Once there is a Windows app, the same tag will build it too, and both downloads will be on one release.
