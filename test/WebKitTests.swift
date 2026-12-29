import AppKit
import WebKit

struct Failure: Error, CustomStringConvertible {
    let description: String
    init(_ message: String) { description = message }
}

@available(macOS 15.4, *)
@MainActor
final class FixtureTab: NSObject, WKWebExtensionTab {
    unowned let host: Host
    let address: URL
    var view: WKWebView?

    init(host: Host, address: URL) {
        self.host = host
        self.address = address
    }

    func window(for context: WKWebExtensionContext) -> WKWebExtensionWindow? { host }
    func url(for context: WKWebExtensionContext) -> URL? { address }
    func webView(for context: WKWebExtensionContext) -> WKWebView? { view }
}

@available(macOS 15.4, *)
@MainActor
final class FixtureWindow: NSObject, WKWebExtensionWindow {
    func isPrivate(for context: WKWebExtensionContext) -> Bool { true }
}

@available(macOS 15.4, *)
@MainActor
final class Host: NSObject, WKWebExtensionControllerDelegate, WKWebExtensionWindow, WKWebExtensionTab {
    let controller: WKWebExtensionController
    let view: WKWebView
    var reloadFromOrigin: Bool?
    var tabRequests: [WKWebExtension.TabConfiguration] = []
    var inactiveTabs: [WKWebExtensionTab] = []
    var selected: FixtureTab?
    var activationContext: WKWebExtensionContext?
    var pinned = false
    var muted = false
    var windowRequests: [WKWebExtension.WindowConfiguration] = []
    var destination: FixtureWindow?
    var closeRequests = 0

    override init() {
        let config = WKWebExtensionController.Configuration.nonPersistent()
        config.defaultWebsiteDataStore = .nonPersistent()
        let page = WKWebViewConfiguration()
        page.websiteDataStore = config.defaultWebsiteDataStore
        config.webViewConfiguration = page
        controller = WKWebExtensionController(configuration: config)
        page.webExtensionController = controller
        view = WKWebView(frame: NSRect(x: 0, y: 0, width: 800, height: 600), configuration: page)
        super.init()
        controller.delegate = self
    }

    func webExtensionController(_ controller: WKWebExtensionController,
                                openWindowsFor context: WKWebExtensionContext) -> [WKWebExtensionWindow] { [self] }
    func tabs(for context: WKWebExtensionContext) -> [WKWebExtensionTab] { inactiveTabs + [self] }
    func isPrivate(for context: WKWebExtensionContext) -> Bool { true }
    func activeTab(for context: WKWebExtensionContext) -> WKWebExtensionTab? { selected ?? self }
    func activate(for context: WKWebExtensionContext) async throws {
        let previous = selected
        selected = nil
        activationContext = context
        controller.didActivateTab(self, previousActiveTab: previous)
    }
    func window(for context: WKWebExtensionContext) -> WKWebExtensionWindow? { self }
    func close(for context: WKWebExtensionContext) async throws { closeRequests += 1 }
    func webView(for context: WKWebExtensionContext) -> WKWebView? { view }
    func isPinned(for context: WKWebExtensionContext) -> Bool { pinned }
    func setPinned(_ value: Bool, for context: WKWebExtensionContext) async throws { pinned = value }
    func isMuted(for context: WKWebExtensionContext) -> Bool { muted }
    func setMuted(_ value: Bool, for context: WKWebExtensionContext) async throws { muted = value }

    func webExtensionController(_ controller: WKWebExtensionController,
                                openNewWindowUsing configuration: WKWebExtension.WindowConfiguration,
                                for context: WKWebExtensionContext) async throws -> (any WKWebExtensionWindow)? {
        windowRequests.append(configuration)
        return destination
    }

    func webExtensionController(_ controller: WKWebExtensionController,
                                openNewTabUsing configuration: WKWebExtension.TabConfiguration,
                                for context: WKWebExtensionContext) async throws -> (any WKWebExtensionTab)? {
        tabRequests.append(configuration)
        return nil
    }

    func reload(fromOrigin: Bool, for context: WKWebExtensionContext) async throws {
        reloadFromOrigin = fromOrigin
        if fromOrigin { view.reloadFromOrigin() } else { view.reload() }
    }

    func wait(_ message: String, until condition: () async throws -> Bool) async throws {
        let deadline = ContinuousClock.now + .seconds(5)
        while try await !condition() {
            if ContinuousClock.now >= deadline { throw Failure(message) }
            try await Task.sleep(for: .milliseconds(25))
        }
    }

    func press(_ keys: String, inFrame: Bool = false, optionCharacter: String? = nil, in tab: WKWebView? = nil) async throws {
        let target = inFrame ? "document.querySelector('iframe').contentWindow" : "window"
        _ = try await (tab ?? view).evaluateJavaScript("""
            {
                const target = \(target)
                for (const key of '\(keys)') {
                    const code = ({ '0': 'Digit0', '/': 'Slash', '`': 'Backquote' })[key] ?? 'Key' + key.toUpperCase()
                    for (const type of ['keydown', 'keyup']) {
                        target.document.dispatchEvent(new target.KeyboardEvent(type, {
                            key: '\(optionCharacter ?? "")' || key, code, altKey: \(optionCharacter != nil),
                            shiftKey: key !== key.toLowerCase(), bubbles: true, cancelable: true
                        }))
                    }
                }
            }
            """)
    }

    func testBackgroundTabs(base: URL) async throws {
        view.load(URLRequest(url: base.appendingPathComponent("links")))
        try await wait("The extension did not start on the links page") {
            try await view.evaluateJavaScript("document.documentElement?.dataset.vimplug === 'on'") as? Bool == true
        }
        try await press("f", optionCharacter: "ƒ")
        try await press("fj")
        try await wait("Option+f did not request both tabs") { tabRequests.count >= 2 }
        let expected = [base.appendingPathComponent("tall"), base.appendingPathComponent("textarea")]
        guard tabRequests.map(\.url) == expected, tabRequests.allSatisfy({ !$0.shouldBeActive }) else {
            throw Failure("Expected two background tabs for the selected links")
        }
        print("ok: synthetic Option+f requests both links in background tabs")
    }

    func testGlobalMark(base: URL, context: WKWebExtensionContext) async throws {
        view.load(URLRequest(url: base.appendingPathComponent("tall")))
        try await wait("The extension did not start on the marked page") {
            try await view.evaluateJavaScript("""
                location.pathname === '/tall' && document.documentElement.dataset.vimplug === 'on'
                """) as? Bool == true
        }
        _ = try await view.evaluateJavaScript("window.scrollTo(0, 1200)")
        try await press("MA")
        _ = try await view.evaluateJavaScript("window.scrollTo(0, 0)")

        let tab = FixtureTab(host: self, address: base.appendingPathComponent("textarea"))
        let other = WKWebView(frame: view.frame, configuration: view.configuration)
        tab.view = other
        inactiveTabs = [tab]
        controller.didOpenTab(tab)
        selected = tab
        controller.didActivateTab(tab, previousActiveTab: self)
        defer {
            selected = nil
            inactiveTabs = []
            controller.didCloseTab(tab)
        }
        other.load(URLRequest(url: tab.address))
        try await wait("The extension did not start in the second tab") {
            try await other.evaluateJavaScript("document.documentElement?.dataset.vimplug === 'on'") as? Bool == true
        }
        guard try await view.evaluateJavaScript("scrollY") as? Int == 0 else {
            throw Failure("The marked page did not scroll back to the top")
        }
        try await press("`A", in: other)
        try await wait("The mark did not activate the original tab in this extension context") {
            activeTab(for: context) === self && activationContext === context
        }
        try await wait("The mark did not restore the original tab's scroll position") {
            try await view.evaluateJavaScript("scrollY") as? Int == 1200
        }
        guard try await other.evaluateJavaScript("scrollY") as? Int == 0 else {
            throw Failure("The jump scrolled the wrong tab")
        }
        print("ok: MA and `A switch back to the marked tab and restore its scroll position")
    }

    func testCacheReload(base: URL) async throws {
        for visit in ["first", "second"] {
            let url = base.appendingPathComponent("cache-probe").appending(queryItems: [URLQueryItem(name: "visit", value: visit)])
            view.load(URLRequest(url: url))
            try await wait("The cache probe did not load") {
                try await view.evaluateJavaScript("""
                    location.search === '?visit=\(visit)' && document.title.startsWith('generation-')
                        && document.documentElement.dataset.vimplug === 'on'
                    """) as? Bool == true
            }
            guard try await view.evaluateJavaScript("document.title") as? String == "generation-1" else {
                throw Failure("An ordinary visit did not reuse the cached script")
            }
        }
        defer { reloadFromOrigin = nil }
        try await press("R")
        try await wait("R did not fetch the cached script from the server") {
            try await view.evaluateJavaScript("document.title") as? String == "generation-2"
        }
        print("ok: two page visits reuse the cached script and R fetches a new copy")
    }

    func testRestoreTab(base: URL) async throws {
        let tab = FixtureTab(host: self, address: base.appendingPathComponent("find"))
        inactiveTabs = [tab]
        controller.didOpenTab(tab)
        inactiveTabs = []
        controller.didCloseTab(tab)

        let before = tabRequests.count
        try await press("X")
        try await wait("X did not request a new tab") { tabRequests.count > before }
        let request = tabRequests[before]
        guard request.url == tab.address, request.index == 0, request.window === self, request.shouldBeActive else {
            throw Failure("Expected X to reopen the closed URL at the start of the same window")
        }
        print("ok: synthetic X requests the closed URL at its original position")
    }

    func testShadowInput() async throws {
        let passed = try await view.evaluateJavaScript("""
            (() => {
                const host = document.createElement('div')
                host.id = 'editor'
                document.body.prepend(host)
                const root = host.attachShadow({ mode: 'open' })
                root.innerHTML = '<button>Edit</button><input>'
                root.querySelector('button').focus()
                const field = root.querySelector('input')
                field.focus()
                return field.dispatchEvent(new KeyboardEvent('keydown', {
                    key: 'x', code: 'KeyX', bubbles: true, cancelable: true, composed: true
                }))
            })()
            """)
        guard passed as? Bool == true else { throw Failure("The extension intercepted x in the field") }
        view.insertText("x")
        _ = try await view.evaluateJavaScript("document.getElementById('editor').shadowRoot.querySelector('button').focus()")
        try await press("gi")
        guard try await view.evaluateJavaScript("""
            document.getElementById('editor').shadowRoot.activeElement?.value
            """) as? String == "x" else { throw Failure("gi did not return to the field containing x") }
        print("ok: x reaches the shadow field and gi refocuses it from a sibling button")
    }

    func testShadowFind(base: URL, textOnly: Bool = false) async throws {
        let content = textOnly ? "one two" : "<div>one two</div>"
        view.load(URLRequest(url: base.appendingPathComponent("shadow")))
        try await wait("The extension did not start on the shadow page") {
            try await view.evaluateJavaScript("""
                location.pathname === '/shadow' && document.documentElement?.dataset.vimplug === 'on'
                """) as? Bool == true
        }
        _ = try await view.evaluateJavaScript("""
            {
                const host = document.getElementById('h')
                host.style.cssText = 'position:fixed; inset:0; text-align:center; font:32px/100vh monospace;'
                    + 'color:black; background:white'
                host.attachShadow({ mode: 'open' }).innerHTML = '\(content)'
            }
            """)

        // Sample the space between words so glyphs and antialiasing cannot obscure the highlight.
        func highlighted() async throws -> Bool {
            let crop = WKSnapshotConfiguration()
            crop.rect = CGRect(x: view.bounds.midX - 2, y: view.bounds.midY - 2, width: 4, height: 4)
            crop.snapshotWidth = 1
            let image = try await view.takeSnapshot(configuration: crop)
            guard let data = image.tiffRepresentation, let pixels = NSBitmapImageRep(data: data),
                  let color = pixels.colorAt(x: 0, y: 0)?.usingColorSpace(.sRGB) else {
                throw Failure("Could not sample the search result in the web view")
            }
            return color.saturationComponent > 0.2
        }

        try await press("/")
        guard try await !highlighted() else { throw Failure("The empty search already showed a highlight") }
        view.insertText("one two")
        try await wait("The search did not highlight the shadow text") { try await highlighted() }
        view.insertText("x")
        try await wait("The highlight remained after the query stopped matching") { try await !highlighted() }
        let location = textOnly ? "directly under the root" : "inside a child div"
        print("ok: / paints and clears a shadow match \(location)")
    }

    func testMoveToWindow() async throws {
        guard let source = view.url else { throw Failure("Missing source URL for W") }
        try await press("W")
        try await wait("W did not report the declined window request") {
            guard windowRequests.count == 1 else { return false }
            return try await view.evaluateJavaScript("!!document.querySelector('[data-vimplug-ui]')") as? Bool == true
        }
        guard closeRequests == 0 else { throw Failure("W closed the source after the host declined the request") }

        destination = FixtureWindow()
        try await press("W")
        try await wait("W did not close the source after the host accepted the request") { closeRequests == 1 }
        guard windowRequests.count == 2,
              windowRequests.allSatisfy({ $0.tabURLs == [source] && $0.shouldBePrivate }) else {
            throw Failure("Expected both W requests to open the source URL in a private window")
        }
        print("ok: W preserves private browsing and closes the source only after the host accepts")
    }

    func testZoom() async throws {
        for (keys, expected) in [("zi", 1.1), ("zo", 1.0), ("zi", 1.1), ("z0", 1.0)] {
            try await press(keys)
            try await wait("\(keys) did not set the page zoom to \(expected)") {
                abs(view.pageZoom - expected) < 0.001
            }
        }
        print("ok: zi, zo and z0 change the page zoom")
    }

    func testTabUpdates() async throws {
        try await press("p", optionCharacter: "π")
        try await wait("Option+p did not pin the tab") { pinned }
        try await press("p", optionCharacter: "π")
        try await wait("Option+p did not unpin the tab") { !pinned }
        print("ok: synthetic Option+p toggles the host tab's pinned state")

        try await press("m", optionCharacter: "µ")
        try await wait("Option+m did not mute the tab") { muted }
        try await press("m", optionCharacter: "µ")
        try await wait("Option+m did not unmute the tab") { !muted }
        print("ok: synthetic Option+m toggles the host tab's muted state")
    }

    func testFrameFocus() async throws {
        _ = try await view.evaluateJavaScript("document.querySelector('iframe').focus()")
        guard try await view.evaluateJavaScript("document.activeElement.tagName") as? String == "IFRAME" else {
            throw Failure("The fixture iframe did not take focus")
        }
        try await press("gF", inFrame: true)
        try await wait("gF left focus inside the iframe") {
            try await view.evaluateJavaScript("document.activeElement.tagName") as? String == "BODY"
        }
        print("ok: gF returns focus to the parent page")
    }

    func run(base: URL) async throws {
        let directory = URL(fileURLWithPath: "dist/safari", isDirectory: true).resolvingSymlinksInPath().absoluteURL
        let ext = try await WKWebExtension(resourceBaseURL: directory)
        let context = WKWebExtensionContext(for: ext)
        // WebKit treats the test view's in-memory data store as private browsing.
        context.hasAccessToPrivateData = true
        for permission in ext.requestedPermissions {
            context.setPermissionStatus(.grantedExplicitly, for: permission)
        }
        context.setPermissionStatus(.grantedExplicitly, for: base)
        try controller.load(context)
        try await context.loadBackgroundContent()
        try await wait("The background did not register a content script") {
            context.hasInjectedContent(for: base)
        }
        try await testBackgroundTabs(base: base)
        try await testShadowInput()
        try await testShadowFind(base: base)
        try await testGlobalMark(base: base, context: context)
        try await testCacheReload(base: base)
        try await testShadowFind(base: base, textOnly: true)
        view.load(URLRequest(url: base.appendingPathComponent("framed")))
        try await wait("The extension did not start in both frames") {
            try await view.evaluateJavaScript("""
                document.documentElement?.dataset.vimplug === 'on' &&
                document.querySelector('iframe')?.contentDocument?.documentElement?.dataset.vimplug === 'on'
                """) as? Bool == true
        }
        print("ok: extension injection in both frames")
        try await testMoveToWindow()
        try await testRestoreTab(base: base)
        try await testTabUpdates()
        try await testZoom()
        try await testFrameFocus()
        try await press("R")
        try await wait("R did not request a reload from the origin") { reloadFromOrigin == true }
        print("ok: R requests a reload from the origin")
        try controller.unload(context)
    }
}

do {
    guard #available(macOS 15.4, *) else { throw Failure("WebKit extension tests require macOS 15.4 or later") }
    NSApplication.shared.setActivationPolicy(.prohibited)
    try await Host().run(base: URL(string: CommandLine.arguments[1])!)
} catch {
    FileHandle.standardError.write(Data("\(error)\n".utf8))
    exit(1)
}
