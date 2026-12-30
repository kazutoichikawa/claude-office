// Claude Office を Mac のアプリとして表示する（WKWebView で画面を開くだけの薄い外枠）。
// - 普段は Claude くん（pet.swift）が画面の下を歩き、クリックするとオフィスが広がって開く（zoom.swift）。閉じると Claude くんに戻る
// - 開いたオフィスは、常にほかのウインドウの手前に出す（メニュー「表示」で切り替え。どの操作スペースにも出る）
// - 画面・API のサーバーが止まっていれば起動し、アプリの終了時に、自分で起動した分だけ止める
// - claude:// や obsidian://、ほかのサイトへのリンクは、担当のアプリで開く
import AppKit
import WebKit

/// 画面のポート。Vite の既定の 5173 はほかのプロジェクトも使うので、このアプリ専用の番号にする
let webPort = 5273
let pageURL = URL(string: "http://localhost:\(webPort)/")!
let healthURL = URL(string: "http://localhost:\(webPort)/api/health")!
let apiURL = URL(string: "http://localhost:8787/api/health")!
let apiBase = "http://localhost:8787/api"
let attentionURL = URL(string: "\(apiBase)/attention")!
let pinnedKey = "alwaysOnTop"

/// 手前に出したまま別のアプリを使うので、アプリが裏にあるときの最初のクリックもそのまま画面に届ける
final class OfficeWebView: WKWebView {
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
}

/// 開発サーバー（画面＝Vite、API＝tsx）の起動と停止
@MainActor
final class DevServers {
    private var processes: [Process] = []
    private let projectDir = Bundle.main.object(forInfoDictionaryKey: "ProjectDir") as? String ?? ""
    static let logURL = FileManager.default.homeDirectoryForCurrentUser
        .appendingPathComponent("Library/Logs/claude-company/server.log")

    static func get(_ url: URL) async -> (status: Int, body: String)? {
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData)
        req.timeoutInterval = 3
        guard let (data, res) = try? await URLSession.shared.data(for: req), let http = res as? HTTPURLResponse else { return nil }
        return (http.statusCode, String(decoding: data, as: UTF8.self))
    }

    /// そのポートで動いているのがオフィスの画面か（別のプロジェクトの画面を出さないため）
    static func isOfficePage() async -> Bool { await get(pageURL)?.body.contains("<title>Claude Office</title>") ?? false }

    func startMissing() async {
        processes.removeAll { !$0.isRunning }
        guard processes.isEmpty else { return } // 起動の途中
        let web = await Self.isOfficePage()
        let api = await Self.get(apiURL) != nil // DB に繋がらずエラーでも、サーバーは動いている
        if !api { start("exec node_modules/.bin/tsx watch server/index.ts") }
        if !web { start("exec node_modules/.bin/vite --port \(webPort) --strictPort") }
    }

    private func start(_ command: String) {
        let p = Process()
        // Finder から起動したアプリには node への PATH が無いので、ログインシェルを通して補う
        p.executableURL = URL(fileURLWithPath: "/bin/zsh")
        p.arguments = ["-lc", "export PATH=\"$PATH:/opt/homebrew/bin:/usr/local/bin\"; \(command)"]
        p.currentDirectoryURL = URL(fileURLWithPath: projectDir)
        p.standardInput = FileHandle.nullDevice
        let fm = FileManager.default
        try? fm.createDirectory(at: Self.logURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        if !fm.fileExists(atPath: Self.logURL.path) { fm.createFile(atPath: Self.logURL.path, contents: nil) }
        if let log = try? FileHandle(forWritingTo: Self.logURL) {
            _ = try? log.seekToEnd()
            p.standardOutput = log
            p.standardError = log
        }
        do {
            try p.run()
            processes.append(p)
        } catch {
            NSLog("サーバーを起動できませんでした: \(error)")
        }
    }

    func stop() {
        let running = processes.filter(\.isRunning)
        running.forEach { $0.terminate() }
        let limit = Date().addingTimeInterval(3)
        while running.contains(where: \.isRunning) && Date() < limit { usleep(50_000) }
    }
}

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, NSMenuItemValidation {
    private var window: NSWindow!
    private var webView: OfficeWebView!
    private let servers = DevServers()
    private var connecting = false
    private var pet: Pet!
    /// 開く・閉じるアニメーションの途中（二重に始めない）
    private var zooming = false
    /// 最後に閉じたときの画面の写し（次に開くアニメーションで使う）
    private var pageSnapshot: NSImage?
    private let background = NSColor(red: 0x16 / 255, green: 0x1a / 255, blue: 0x33 / 255, alpha: 1)

    private var pinned: Bool {
        get { UserDefaults.standard.bool(forKey: pinnedKey) }
        set { UserDefaults.standard.set(newValue, forKey: pinnedKey) }
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        UserDefaults.standard.register(defaults: [pinnedKey: true])
        NSApp.mainMenu = makeMenu()

        let config = WKWebViewConfiguration()
        config.userContentController.add(self, name: "openBehind")
        webView = OfficeWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.underPageBackgroundColor = background

        window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 760, height: 620),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered, defer: false)
        window.title = "Claude Office"
        window.isReleasedWhenClosed = false
        window.delegate = self
        window.animationBehavior = .none // 動きは Zoom で付ける
        window.minSize = NSSize(width: 360, height: 280)
        window.backgroundColor = background
        window.appearance = NSAppearance(named: .darkAqua)
        window.contentView = webView
        window.center()
        window.setFrameAutosaveName("office") // 前回の位置と大きさに戻す
        applyPinned()
        // 黄色のボタンも、Dock にしまう代わりに Claude くんに戻す
        let mini = window.standardWindowButton(.miniaturizeButton)
        mini?.target = self
        mini?.action = #selector(closeOffice)

        let menu = NSMenu()
        let open = menu.addItem(withTitle: "オフィスを開く", action: #selector(openOffice), keyEquivalent: HotKey.menuKey)
        open.keyEquivalentModifierMask = HotKey.menuModifiers
        open.target = self
        menu.addItem(.separator())
        menu.addItem(withTitle: "Claude Office を終了", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "")
        pet = Pet(menu: menu, onClick: { [weak self] in self?.openOffice(nil) }, onBubble: { [weak self] in self?.bubbleClicked($0) })
        pet.show()
        HotKey.register { [weak self] in self?.toggleOffice() }
        connect()
        watchAttention()
        NSWorkspace.shared.notificationCenter.addObserver(
            self, selector: #selector(otherAppActivated), name: NSWorkspace.didActivateApplicationNotification, object: nil)
    }

    /// 対応待ちの Claude と、まだ読んでいない返答を数秒ごとに確かめ、Claude くんのまわりに吹き出しで出す（オフィスが閉じているあいだだけ見える）
    private func watchAttention() {
        Task {
            while !Task.isCancelled {
                await refreshPet()
                try? await Task.sleep(for: .seconds(3))
            }
        }
    }

    private func refreshPet() async {
        struct Reply: Decodable { let items: [PetItem] }
        let res = await DevServers.get(attentionURL)
        let reply = res?.status == 200 ? try? JSONDecoder().decode(Reply.self, from: Data(res!.body.utf8)) : nil
        pet.items = reply?.items ?? []
    }

    /// 吹き出しを押した：そのセッションを Claude Desktop で開き、未読なら読んだことにする。開くものが無ければオフィスを開く
    private func bubbleClicked(_ item: PetItem) {
        guard let link = item.url, let url = URL(string: link), url.scheme == "claude", NSWorkspace.shared.open(url) else {
            return openOffice(nil)
        }
        pet.hop()
        Task {
            if item.kind == "unread", let id = item.sessionId.addingPercentEncoding(withAllowedCharacters: .alphanumerics),
               let readURL = URL(string: "\(apiBase)/sessions/\(id)/read") {
                var req = URLRequest(url: readURL)
                req.httpMethod = "POST"
                _ = try? await URLSession.shared.data(for: req)
            }
            await refreshPet()
        }
    }

    func applicationWillTerminate(_ notification: Notification) { servers.stop() }

    /// Dock のアイコンを押した・もう一度起動した
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        openOffice(nil)
        return false
    }

    // ---------- 開く・閉じる ----------

    @objc private func openOffice(_ sender: Any?) {
        guard !zooming else { return }
        guard !window.isVisible else {
            window.makeKeyAndOrderFront(nil)
            return NSApp.activate(ignoringOtherApps: true)
        }
        zooming = true
        pet.hop()
        Task {
            try? await Task.sleep(for: .milliseconds(280)) // ぴょんと跳ねてから広がる
            let from = pet.bodyFrame
            pet.hide()
            Zoom.run(from: from, to: window.frame, picture: windowPicture()) { [self] in
                window.makeKeyAndOrderFront(nil)
                window.makeFirstResponder(webView) // 開いてすぐ control + ] などのキーが画面に届くように
                NSApp.activate(ignoringOtherApps: true)
            } done: { [self] in
                zooming = false
            }
        }
    }

    /// ショートカット：開いていれば閉じる。固定を外していてほかのウインドウの裏にあるときは、閉じずに手前に出す
    private func toggleOffice() {
        if window.isVisible, pinned || NSApp.isActive { closeOffice(nil) } else { openOffice(nil) }
    }

    /// 閉じてもアプリは残す（サーバーがフックを受け続ける）。オフィスは縮んで Claude くんに戻る
    @objc private func closeOffice(_ sender: Any?) {
        guard !zooming, window.isVisible else { return }
        zooming = true
        if window.styleMask.contains(.fullScreen) {
            // 全画面のままでは隠せないので、抜け終わってから閉じる（windowDidExitFullScreen）
            closeAfterFullScreen = true
            return window.toggleFullScreen(nil)
        }
        webView.takeSnapshot(with: nil) { [self] image, _ in
            if let image { pageSnapshot = image }
            let from = window.frame
            Zoom.run(from: from, to: pet.bodyFrame, picture: windowPicture()) { [self] in
                pet.show(hopping: true)
            } done: { [self] in
                zooming = false
            }
            window.orderOut(nil)
        }
    }

    private var closeAfterFullScreen = false

    func windowDidExitFullScreen(_ notification: Notification) {
        guard closeAfterFullScreen else { return }
        closeAfterFullScreen = false
        zooming = false
        closeOffice(nil)
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        closeOffice(nil)
        return false
    }

    private func windowPicture() -> NSImage {
        Zoom.picture(
            size: window.frame.size, titleBarHeight: window.frame.height - window.contentLayoutRect.height,
            background: background, page: pageSnapshot)
    }

    // ---------- 接続 ----------

    private func connect() {
        guard !connecting else { return }
        connecting = true
        showMessage("オフィスを開いています…")
        Task {
            defer { connecting = false }
            await servers.startMissing()
            for _ in 0..<30 {
                if await DevServers.isOfficePage(), await DevServers.get(healthURL)?.status == 200 {
                    webView.load(URLRequest(url: pageURL))
                    return
                }
                try? await Task.sleep(for: .seconds(1))
            }
            showMessage("""
            オフィスにつながりませんでした。<br>
            Docker の postgres が動いているか確かめて、⌘R で読み込み直してください。<br>
            <small>ログ：~/Library/Logs/claude-company/server.log</small>
            """)
        }
    }

    private func showMessage(_ html: String) {
        webView.loadHTMLString("""
        <!doctype html><meta charset="utf-8"><body style="margin:0;height:100vh;display:grid;place-items:center;\
        background:#161a33;color:#eef0ff;font:14px/1.8 -apple-system;text-align:center"><p>\(html)</p>
        """, baseURL: nil)
    }

    // ---------- リンク ----------

    private func isOffice(_ url: URL) -> Bool { url.host == pageURL.host && url.port == pageURL.port }

    private func openOutside(_ url: URL) {
        guard ["http", "https", "claude", "obsidian"].contains(url.scheme?.lowercased() ?? "") else { return }
        NSWorkspace.shared.open(url)
    }

    /// この時刻までは、Claude Desktop が自分で手前に出てきても、オフィスを手前に戻す
    private var keepFrontUntil = Date.distantPast
    private let keepFrontFor: TimeInterval = 2

    /// control + ] で選んだセッション：Claude Desktop には裏で開かせ、続けて選べるようにオフィスを手前に残す
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        let origin = message.frameInfo.securityOrigin
        guard message.name == "openBehind", origin.host == pageURL.host, origin.port == pageURL.port,
              let link = message.body as? String, let url = URL(string: link), url.scheme == "claude" else { return }
        keepFrontUntil = Date().addingTimeInterval(keepFrontFor)
        let config = NSWorkspace.OpenConfiguration()
        config.activates = false
        NSWorkspace.shared.open(url, configuration: config)
    }

    /// リンクを受け取った Claude Desktop は自分で手前に出てくるので、すぐ戻す。利用者がクリックや ⌘Tab で移ったときは戻さない
    @objc private func otherAppActivated(_ note: Notification) {
        guard Date() < keepFrontUntil, window.isVisible,
              let app = note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication,
              app.bundleIdentifier == "com.anthropic.claudefordesktop" else { return }
        let clicked = CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: .leftMouseDown) < 0.5
        guard !clicked, !NSEvent.modifierFlags.contains(.command) else {
            keepFrontUntil = .distantPast
            return
        }
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(webView)
        NSApp.activate(ignoringOtherApps: true)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url, url.scheme != "about" else { return decisionHandler(.allow) }
        // 新しいタブで開くリンク（targetFrame が無い）は createWebViewWith に任せる
        if action.targetFrame == nil || isOffice(url) { return decisionHandler(.allow) }
        decisionHandler(.cancel)
        openOutside(url)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url { openOutside(url) }
        return nil
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        // 読み込み直したときにサーバーが止まっていた → 起動からやり直す
        if (error as NSError).domain == NSURLErrorDomain, (error as NSError).code != NSURLErrorCancelled { connect() }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { connect() }

    // ---------- メニュー ----------

    private func applyPinned() {
        window.level = pinned ? .floating : .normal
        window.collectionBehavior = pinned ? [.canJoinAllSpaces, .fullScreenAuxiliary] : [.fullScreenPrimary]
    }

    @objc private func togglePinned(_ sender: Any?) {
        pinned.toggle()
        applyPinned()
    }

    @objc private func reload(_ sender: Any?) { connect() }

    func validateMenuItem(_ item: NSMenuItem) -> Bool {
        if item.action == #selector(togglePinned) { item.state = pinned ? .on : .off }
        return true
    }

    private func makeMenu() -> NSMenu {
        let main = NSMenu()
        func add(_ title: String, _ items: [NSMenuItem]) {
            let menu = NSMenu(title: title)
            items.forEach(menu.addItem)
            let holder = NSMenuItem()
            holder.submenu = menu
            main.addItem(holder)
        }
        func item(_ title: String, _ action: Selector, _ key: String = "", _ mods: NSEvent.ModifierFlags = .command) -> NSMenuItem {
            let i = NSMenuItem(title: title, action: action, keyEquivalent: key)
            i.keyEquivalentModifierMask = mods
            return i
        }
        add("Claude Office", [
            item("Claude Office を隠す", #selector(NSApplication.hide(_:)), "h"),
            .separator(),
            item("Claude Office を終了", #selector(NSApplication.terminate(_:)), "q"),
        ])
        // コピーや貼り付けのキーは、このメニューがあって初めて画面の入力欄に届く
        add("編集", [
            item("取り消す", Selector(("undo:")), "z"),
            item("やり直す", Selector(("redo:")), "z", [.command, .shift]),
            .separator(),
            item("カット", #selector(NSText.cut(_:)), "x"),
            item("コピー", #selector(NSText.copy(_:)), "c"),
            item("ペースト", #selector(NSText.paste(_:)), "v"),
            item("すべてを選択", #selector(NSText.selectAll(_:)), "a"),
        ])
        add("表示", [
            item("常に手前に表示", #selector(togglePinned), "t"),
            item("読み込み直す", #selector(reload), "r"),
        ])
        add("ウインドウ", [
            item("オフィスを開く", #selector(openOffice), "0"),
            item("Claudeくんに戻す", #selector(closeOffice), "m"),
            item("閉じる", #selector(NSWindow.performClose(_:)), "w"),
        ])
        return main
    }
}

MainActor.assumeIsolated {
    let app = NSApplication.shared
    let delegate = AppDelegate()
    app.delegate = delegate
    app.setActivationPolicy(.regular)
    withExtendedLifetime(delegate) { app.run() } // delegate は弱参照なので、終わるまで持っておく
}
