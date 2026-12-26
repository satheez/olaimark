import AppKit
import UniformTypeIdentifiers
import WebKit

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate {
    private var window: NSWindow!
    private var web: WKWebView!
    private let bridge = Bridge()
    private var page: URL!
    private var quitting = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.mainMenu = Menus.build(target: self, action: #selector(run(_:)))
        guard let found = Self.findPage() else {
            let alert = NSAlert()
            alert.messageText = "Olaimark is incomplete"
            alert.informativeText = "Its interface is missing from the app. Build it again with mac/scripts/build-app.sh."
            alert.runModal()
            NSApp.terminate(nil)
            return
        }
        page = found

        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.userContentController.addScriptMessageHandler(bridge, contentWorld: .page, name: "olaimark")
        web = WKWebView(frame: NSRect(x: 0, y: 0, width: 1180, height: 760), configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsMagnification = false
        web.allowsBackForwardNavigationGestures = false
        #if DEBUG
        web.isInspectable = true
        #endif

        window = NSWindow(
            contentRect: web.frame,
            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        window.title = "Olaimark"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.isReleasedWhenClosed = false
        window.minSize = NSSize(width: 720, height: 460)
        window.tabbingMode = .disallowed
        window.isRestorable = false // macOS would keep a picture of the window
        window.collectionBehavior.insert(.fullScreenPrimary)
        window.contentView = web
        window.delegate = self
        window.center()
        window.setFrameAutosaveName("Main")

        bridge.window = window
        bridge.onFolderChange = { [weak self] in self?.tell("changed()") }
        // Appear once there is something to show, instead of flashing an empty window.
        bridge.onReady = { [weak self] in self?.appear() }
        Task { @MainActor [weak self] in
            try? await Task.sleep(for: .seconds(4))
            self?.appear()
        }
        watchForLeaving()
        web.loadFileURL(page, allowingReadAccessTo: page.deletingLastPathComponent())
    }

    /// Lock when nobody is at the Mac: it sleeps, its screen locks, or someone else signs in.
    private func watchForLeaving() {
        let workspace = NSWorkspace.shared.notificationCenter
        for name in [NSWorkspace.willSleepNotification, NSWorkspace.screensDidSleepNotification, NSWorkspace.sessionDidResignActiveNotification] {
            workspace.addObserver(self, selector: #selector(lockNow), name: name, object: nil)
        }
        DistributedNotificationCenter.default().addObserver(self, selector: #selector(lockNow), name: Notification.Name("com.apple.screenIsLocked"), object: nil)
    }

    @objc private func lockNow() { tell("lock()") }

    private var appeared = false
    private func appear() {
        guard !appeared else { return }
        appeared = true
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(web)
        NSApp.activate(ignoringOtherApps: true)
        placeButtons()
    }

    /// Resources/web in the app, or web/dist in the project when run from Xcode.
    private static func findPage() -> URL? {
        var places: [URL] = []
        if let r = Bundle.main.resourceURL { places.append(r.appendingPathComponent("web/index.html")) }
        #if DEBUG
        places.append(URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("../../../web/dist/index.html").standardizedFileURL)
        #endif
        return places.first { FileManager.default.fileExists(atPath: $0.path) }
    }

    // MARK: Talking to the interface

    private func tell(_ call: String) {
        web?.evaluateJavaScript("void window.olaimark?.\(call)", completionHandler: nil)
    }

    @objc private func run(_ sender: NSMenuItem) {
        guard let command = sender.representedObject as? String else { return }
        if !window.isVisible { window.makeKeyAndOrderFront(nil) }
        tell("command('\(command)')")
    }

    // MARK: Saving before leaving

    func applicationDidBecomeActive(_ notification: Notification) { tell("changed()") }
    func applicationDidResignActive(_ notification: Notification) { tell("flush()") }
    func windowWillClose(_ notification: Notification) { tell("flush()") }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard appeared, web != nil else { return .terminateNow }
        guard !quitting else { return .terminateLater }
        quitting = true
        var answered = false
        let finish: @MainActor (Bool) -> Void = { [weak self] saved in
            guard !answered else { return }
            answered = true
            self?.quitting = false
            NSApp.reply(toApplicationShouldTerminate: saved || Self.quitAnyway())
        }
        web.callAsyncJavaScript("return window.olaimark ? await window.olaimark.flush() : true", arguments: [:], in: nil, in: .page) { result in
            var saved = false
            if case .success(let value) = result { saved = (value as? Bool) ?? false }
            MainActor.assumeIsolated { finish(saved) }
        }
        Task { @MainActor in
            try? await Task.sleep(for: .seconds(8))
            finish(false)
        }
        return .terminateLater
    }

    private static func quitAnyway() -> Bool {
        let alert = NSAlert()
        alert.alertStyle = .warning
        alert.messageText = "Your last changes aren’t saved"
        alert.informativeText = "The notes folder can’t be written to right now. If you quit, those changes are lost."
        alert.addButton(withTitle: "Don’t Quit")
        alert.addButton(withTitle: "Quit Anyway")
        return alert.runModal() == .alertSecondButtonReturn
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }
    func applicationSupportsSecureRestorableState(_ app: NSApplication) -> Bool { true }
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        if !hasVisibleWindows { window?.makeKeyAndOrderFront(nil) }
        return true
    }

    // MARK: The window

    /// Centre the close, minimise and zoom buttons in the interface's own top bar.
    private func placeButtons() {
        guard !window.styleMask.contains(.fullScreen) else { return }
        let buttons = [NSWindow.ButtonType.closeButton, .miniaturizeButton, .zoomButton].compactMap { window.standardWindowButton($0) }
        guard buttons.count == 3, let bar = buttons[0].superview?.superview else { return }
        let height: CGFloat = 52
        var frame = bar.frame
        frame.size.height = height
        frame.origin.y = window.frame.height - height
        bar.frame = frame
        for (k, b) in buttons.enumerated() {
            b.setFrameOrigin(NSPoint(x: 19 + CGFloat(k) * 21, y: (height - b.frame.height) / 2))
        }
    }

    func windowDidResize(_ notification: Notification) { placeButtons() }
    func windowDidBecomeKey(_ notification: Notification) { placeButtons() }
    func windowDidEnterFullScreen(_ notification: Notification) { tell("fullScreen(true)") }
    func windowDidExitFullScreen(_ notification: Notification) {
        tell("fullScreen(false)")
        placeButtons()
    }

    // MARK: The web view shows one page and never leaves it

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction) async -> WKNavigationActionPolicy {
        navigationAction.request.url?.standardizedFileURL.path == page.standardizedFileURL.path ? .allow : .cancel
    }

    /// "Insert picture…" uses the page's file picker, which a web view leaves to the app.
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo) async -> [URL]? {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = false
        panel.canChooseFiles = true
        panel.allowedContentTypes = [.image]
        panel.prompt = "Insert"
        return panel.runModal() == .OK ? panel.urls : nil
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        web.loadFileURL(page, allowingReadAccessTo: page.deletingLastPathComponent())
    }
}
