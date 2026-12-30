// セッションを Claude Desktop で開きつつ、続けて選べるようにオフィスを手前に残す。
// Claude Desktop のウインドウが別のデスクトップ（操作スペース）にあれば、そこへ移ってからオフィスを手前に戻す
import AppKit

@MainActor
final class BehindOpener: NSObject {
    private let bundleID: String
    private let window: NSWindow
    private let focus: NSView
    /// この時刻までは、Claude Desktop が自分で手前に出てきても、オフィスを手前に戻す
    private var keepFrontUntil = Date.distantPast
    /// 別のデスクトップへ移るのを待っているあいだの処理
    private var moving: Task<Void, Never>?
    private var spaceChangedAt: Date?

    /// 手前に戻し続ける長さと、移るのを待つ上限（秒）。合計を SessionList.tsx の KEEP_MS と合わせる
    private static let keepFor: TimeInterval = 2
    private static let moveLimit: TimeInterval = 3
    /// デスクトップが切り替わる動きが落ち着くまで（秒）
    private static let settle: TimeInterval = 0.3

    init(window: NSWindow, focus: NSView, bundleID: String = "com.anthropic.claudefordesktop") {
        self.window = window
        self.focus = focus
        self.bundleID = bundleID
        super.init()
        let center = NSWorkspace.shared.notificationCenter
        center.addObserver(self, selector: #selector(otherAppActivated), name: NSWorkspace.didActivateApplicationNotification, object: nil)
        center.addObserver(self, selector: #selector(spaceChanged), name: NSWorkspace.activeSpaceDidChangeNotification, object: nil)
    }

    func open(_ url: URL) {
        open { NSWorkspace.shared.open(url, configuration: $0) }
    }

    /// launch には、手前に出すかどうかを決めた設定を渡す
    func open(_ launch: (NSWorkspace.OpenConfiguration) -> Void) {
        moving?.cancel()
        moving = nil
        let config = NSWorkspace.OpenConfiguration()
        if targetIsHere {
            config.activates = false
            keepFrontUntil = Date().addingTimeInterval(Self.keepFor)
            return launch(config)
        }
        // 手前に出すと、macOS がそのウインドウのあるデスクトップへ移る
        config.activates = true
        keepFrontUntil = .distantPast
        spaceChangedAt = nil
        let start = Date()
        launch(config)
        moving = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(50))
                guard let self, !Task.isCancelled else { return }
                if userTookOver(since: start) { break }
                let moved = spaceChangedAt.map { Date().timeIntervalSince($0) >= Self.settle } ?? false
                // 移れないとき（ウインドウが無いなど）も、待ちすぎずに戻す
                guard (moved && targetIsHere) || Date().timeIntervalSince(start) > Self.moveLimit else { continue }
                keepFrontUntil = Date().addingTimeInterval(Self.keepFor)
                bringBack()
                break
            }
            if !Task.isCancelled { self?.moving = nil }
        }
    }

    /// 対象のアプリのウインドウが、いま見えているデスクトップにあるか（吹き出しなどの小さなものは数えない）
    private var targetIsHere: Bool {
        let pids = Set(NSRunningApplication.runningApplications(withBundleIdentifier: bundleID).map(\.processIdentifier))
        let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
        return list.contains { info in
            guard let pid = info[kCGWindowOwnerPID as String] as? pid_t, pids.contains(pid),
                  info[kCGWindowLayer as String] as? Int == 0,
                  let bounds = info[kCGWindowBounds as String] as? [String: Double] else { return false }
            return (bounds["Width"] ?? 0) >= 300 && (bounds["Height"] ?? 0) >= 200
        }
    }

    /// 待っているあいだに、利用者がクリックや ⌘Tab で自分から移ったか
    private func userTookOver(since start: Date) -> Bool {
        let click = CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: .leftMouseDown)
        if click < Date().timeIntervalSince(start) || NSEvent.modifierFlags.contains(.command) { return true }
        guard let front = NSWorkspace.shared.frontmostApplication else { return false }
        return front.bundleIdentifier != bundleID && front != .current
    }

    @objc private func spaceChanged(_ note: Notification) { spaceChangedAt = Date() }

    /// リンクを受け取った Claude Desktop は自分で手前に出てくるので、すぐ戻す。利用者がクリックや ⌘Tab で移ったときは戻さない
    @objc private func otherAppActivated(_ note: Notification) {
        guard moving == nil, Date() < keepFrontUntil,
              let app = note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication,
              app.bundleIdentifier == bundleID else { return }
        let clicked = CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: .leftMouseDown) < 0.5
        guard !clicked, !NSEvent.modifierFlags.contains(.command) else {
            keepFrontUntil = .distantPast
            return
        }
        bringBack()
    }

    private func bringBack() {
        guard window.isVisible else { return }
        // 「常に手前に表示」を外しているときは、オフィスも元のデスクトップに残っているので、いまのデスクトップへ連れてくる
        let bring = !window.isOnActiveSpace && !window.collectionBehavior.contains(.canJoinAllSpaces)
        if bring { window.collectionBehavior.insert(.moveToActiveSpace) }
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(focus)
        NSApp.activate(ignoringOtherApps: true)
        guard bring else { return }
        Task { // すぐ外すと、元のデスクトップへ引き戻される
            try? await Task.sleep(for: .milliseconds(600))
            window.collectionBehavior.remove(.moveToActiveSpace)
        }
    }
}
