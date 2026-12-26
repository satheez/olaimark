import AppKit

/// The menu bar. Most items carry the name of a command in web/src/app.js.
@MainActor
enum Menus {
    static func build(target: AnyObject, action: Selector) -> NSMenu {
        func item(_ title: String, _ command: String, _ key: String = "", _ mods: NSEvent.ModifierFlags = .command) -> NSMenuItem {
            let i = NSMenuItem(title: title, action: action, keyEquivalent: key)
            i.keyEquivalentModifierMask = mods
            i.target = target
            i.representedObject = command
            return i
        }
        func system(_ title: String, _ selector: Selector, _ key: String = "", _ mods: NSEvent.ModifierFlags = .command) -> NSMenuItem {
            let i = NSMenuItem(title: title, action: selector, keyEquivalent: key)
            i.keyEquivalentModifierMask = mods
            return i
        }
        func menu(_ title: String, _ items: [NSMenuItem]) -> NSMenuItem {
            let m = NSMenu(title: title)
            for i in items { m.addItem(i) }
            let holder = NSMenuItem(title: title, action: nil, keyEquivalent: "")
            holder.submenu = m
            return holder
        }
        func line() -> NSMenuItem { .separator() }
        let up = String(Character(UnicodeScalar(UInt32(NSUpArrowFunctionKey))!))
        let down = String(Character(UnicodeScalar(UInt32(NSDownArrowFunctionKey))!))

        let bar = NSMenu()
        bar.addItem(menu("Olaimark", [
            system("About Olaimark", #selector(NSApplication.orderFrontStandardAboutPanel(_:))),
            line(),
            item("Settings…", "settings", ","),
            item("Lock Olaimark", "lock", "l"),
            line(),
            system("Hide Olaimark", #selector(NSApplication.hide(_:)), "h"),
            system("Hide Others", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]),
            system("Show All", #selector(NSApplication.unhideAllApplications(_:))),
            line(),
            system("Quit Olaimark", #selector(NSApplication.terminate(_:)), "q"),
        ]))
        bar.addItem(menu("File", [
            item("New Note", "new", "n"),
            item("New Folder…", "newFolder", "n", [.command, .shift]),
            line(),
            item("Go to Anything…", "quick", "p"),
            item("Notes Folder…", "folder", "o"),
            item("Import from Standard Notes…", "import"),
            item("Export Note…", "exportNote", "e", [.command, .shift]),
            item("Export All Notes…", "exportAll"),
            item("Note History…", "history"),
            line(),
            item("Save Now", "save", "s"),
            item("Add Tag…", "tag", "t", [.command, .shift]),
            item("Star or Unstar Note", "star", "d", [.command, .shift]),
            item("Pin or Unpin Note", "pin"),
            item("Read Only or Writable", "readonly", "r", [.command, .shift]),
            item("Archive or Unarchive Note", "archive", "a", [.command, .shift]),
            item("Move Note to Trash", "trash"),
            line(),
            system("Close Window", #selector(NSWindow.performClose(_:)), "w"),
        ]))
        bar.addItem(menu("Edit", [
            item("Undo", "undo", "z"),
            item("Redo", "redo", "z", [.command, .shift]),
            line(),
            system("Cut", #selector(NSText.cut(_:)), "x"),
            system("Copy", #selector(NSText.copy(_:)), "c"),
            system("Paste", #selector(NSText.paste(_:)), "v"),
            item("Paste Without Formatting", "pastePlain", "v", [.command, .shift]),
            system("Select All", #selector(NSText.selectAll(_:)), "a"),
            line(),
            item("Find in Note…", "find", "f"),
            item("Find and Replace…", "replace", "f", [.command, .option]),
            item("Find Next", "findNext", "g"),
            item("Find Previous", "findPrevious", "g", [.command, .shift]),
            item("Search All Notes", "search", "f", [.command, .shift]),
        ]))
        bar.addItem(menu("Format", [
            item("Text", "p", "0", [.command, .option]),
            item("Heading 1", "h1", "1", [.command, .option]),
            item("Heading 2", "h2", "2", [.command, .option]),
            item("Heading 3", "h3", "3", [.command, .option]),
            item("Quote", "quote"),
            line(),
            item("Bold", "bold", "b"),
            item("Italic", "italic", "i"),
            item("Underline", "underline", "u"),
            item("Strikethrough", "strike", "x", [.command, .shift]),
            item("Highlight", "highlight", "h", [.command, .shift]),
            item("Code", "code", "e"),
            item("Link…", "link", "k"),
            item("Clear Formatting", "clear"),
            line(),
            item("Numbered List", "number", "7", [.command, .shift]),
            item("Bulleted List", "bullet", "8", [.command, .shift]),
            item("Checklist", "todo", "9", [.command, .shift]),
            item("Tick or Untick", "check", "\r"),
            item("Indent", "indent", "]"),
            item("Outdent", "outdent", "["),
            item("Move Line Up", "moveUp", up, [.option]),
            item("Move Line Down", "moveDown", down, [.option]),
            line(),
            item("Divider", "divider"),
            item("Table", "table", "t", [.command, .option]),
            item("Picture…", "picture", "i", [.command, .option]),
        ]))
        bar.addItem(menu("View", [
            item("Show or Hide Folders", "sidebar", "s", [.command, .option]),
            item("Show or Hide Both Sidebars", "panels", "\\"),
            line(),
            item("Bigger Text", "bigger", "+"),
            item("Smaller Text", "smaller", "-"),
            item("Normal Text Size", "normalSize", "0"),
            line(),
            system("Enter Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]),
        ]))
        let windows = menu("Window", [
            system("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"),
            system("Zoom", #selector(NSWindow.performZoom(_:))),
        ])
        bar.addItem(windows)
        NSApp.windowsMenu = windows.submenu
        return bar
    }
}
