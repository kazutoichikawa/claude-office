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
/// API は、画面のサーバーが鍵を付けて中継する（直接は使えない）
let apiBase = "http://localhost:\(webPort)/api"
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
final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, WKScriptMessageHandlerWithReply, NSMenuItemValidation {
    private var window: NSWindow!
    private var webView: OfficeWebView!
    private let servers = DevServers()
    private var connecting = false
    private var pet: Pet!
    /// 開く・閉じるアニメーションの途中（二重に始めない）
    private var zooming = false
    private var behind: BehindOpener!
    private var shortcutKeys: ShortcutKeys!
    /// Claude くんのメニューの「オフィスを開く」。ショートカットキーを添える
    private var openItem: NSMenuItem!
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
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "shortcuts")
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
        behind = BehindOpener(window: window, focus: webView)
        // 黄色のボタンも、Dock にしまう代わりに Claude くんに戻す
        let mini = window.standardWindowButton(.miniaturizeButton)
        mini?.target = self
        mini?.action = #selector(closeOffice)

        let menu = NSMenu()
        openItem = menu.addItem(withTitle: "オフィスを開く", action: #selector(openOffice), keyEquivalent: "")
        openItem.target = self
        menu.addItem(.separator())
        menu.addItem(withTitle: "Claude Office を終了", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "")
        pet = Pet(menu: menu, onClick: { [weak self] in self?.openOffice(nil) }, onBubble: { [weak self] in self?.bubbleClicked($0) })
        pet.show()
        shortcutKeys = ShortcutKeys(
            onOffice: { [weak self] in self?.toggleOffice() },
            onPress: { [weak self] in self?.pressedOutside($0) },
            onRelease: { [weak self] in self?.sendShortcut($0, "release") })
        showOpenKey()
        connect()
        watchAttention()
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

    // ---------- ショートカットキー（hotkey.swift） ----------

    func applicationDidBecomeActive(_ notification: Notification) { updateSwitchKeys() }
    func applicationDidResignActive(_ notification: Notification) { updateSwitchKeys() }
    func applicationDidHide(_ notification: Notification) { updateSwitchKeys() }
    func applicationDidUnhide(_ notification: Notification) { updateSwitchKeys() }

    /// オフィスが閉じているあいだは、ほかのアプリのキーを取らない
    private func updateSwitchKeys() { shortcutKeys?.set(outside: window.isVisible && !NSApp.isHidden && !NSApp.isActive) }

    /// 選んでいるところが見え、続きのキー（Esc など）も届くように、オフィスを手前に出す
    private func pressedOutside(_ action: String) {
        guard window.isVisible, !zooming else { return }
        sendShortcut(action, "press")
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(webView)
        NSApp.activate(ignoringOtherApps: true)
    }

    /// 画面に、どの操作のキーかを知らせる（src/app/shortcuts.ts の listenShortcuts）
    private func sendShortcut(_ action: String, _ phase: String) {
        webView.evaluateJavaScript("window.dispatchEvent(new CustomEvent('office-shortcut', { detail: { action: '\(action)', phase: '\(phase)' } })); 0")
    }

    private func showOpenKey() {
        guard let shortcut = shortcutKeys.shortcuts["office"] else { return }
        openItem.keyEquivalent = shortcut.menuKey
        openItem.keyEquivalentModifierMask = shortcut.menuModifiers
    }

    /// 設定ページから：{ keys } でキーを変え、ほかで使われているものを返す。{ paused } で、新しいキーを押してもらうあいだ止める
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping @MainActor (Any?, String?) -> Void) {
        let origin = message.frameInfo.securityOrigin
        guard message.name == "shortcuts", origin.host == pageURL.host, origin.port == pageURL.port,
              let body = message.body as? [String: Any] else { return replyHandler(nil, "受け取れないメッセージです") }
        if body["paused"] != nil {
            shortcutKeys.pause()
            return replyHandler(["taken": [String]()], nil)
        }
        guard let keys = body["keys"], JSONSerialization.isValidJSONObject(keys),
              let data = try? JSONSerialization.data(withJSONObject: keys),
              let shortcuts = try? JSONDecoder().decode([String: Shortcut].self, from: data) else { return replyHandler(nil, "キーを読めませんでした") }
        let taken = shortcutKeys.change(shortcuts)
        showOpenKey()
        replyHandler(["taken": taken], nil)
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
        moveToRightEdge()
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

    /// 開くときは、いつも画面の右端に寄せる（メニューバーと Dock は避ける）。大きさと上下の位置は前回のまま。画面がいくつもあれば、前回あった画面
    private func moveToRightEdge() {
        func overlap(_ s: NSScreen) -> CGFloat {
            let r = s.frame.intersection(window.frame)
            return r.width * r.height
        }
        guard let area = NSScreen.screens.max(by: { overlap($0) < overlap($1) })?.visibleFrame else { return }
        var frame = window.frame
        frame.size.width = min(frame.width, area.width)
        frame.size.height = min(frame.height, area.height)
        frame.origin.x = area.maxX - frame.width
        frame.origin.y = min(max(frame.minY, area.minY), area.maxY - frame.height)
        window.setFrame(frame, display: false)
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
            updateSwitchKeys()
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

    /// control + ] / [ で選んだセッション：Claude Desktop で開き、続けて選べるようにオフィスを手前に残す（behind.swift）
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        let origin = message.frameInfo.securityOrigin
        guard message.name == "openBehind", origin.host == pageURL.host, origin.port == pageURL.port,
              let link = message.body as? String, let url = URL(string: link), url.scheme == "claude" else { return }
        behind.open(url)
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

    /// 画面の「ファイルを選ぶ」（WKWebView は、これが無いと押しても何も出ない）
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping @MainActor ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = false
        panel.beginSheetModal(for: window) { completionHandler($0 == .OK ? panel.urls : nil) }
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
