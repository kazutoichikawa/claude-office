// 画面の下を歩く Claude くん。透明な小さいウインドウを動かして歩かせる。クリックで onClick を呼ぶ
import AppKit

private let dot: CGFloat = 4 // ドット絵の1マス（pt）
private let hopRoom: CGFloat = 16 // 跳ねるための頭の上の余白
private let bubbleRoom: CGFloat = 34 // 頭の上の吹き出しのための余白
private let topRoom = bubbleRoom + hopRoom
private let sideRoom: CGFloat = 4 * dot // 横に浮かぶハートのための左右の余白
private let walkSpeed: CGFloat = 36 // 1秒に進む量（pt）

/// 利用者の対応を待っている Claude（GET /api/attention）
struct Attention: Decodable, Equatable {
    let state: String
    let emoji: String
    let label: String
    let count: Int
}

/// まだ読んでいない返答（GET /api/attention）。count は件数、ほかはいちばん新しいもの
struct Unread: Decodable, Equatable {
    let sessionId: String
    let title: String
    let url: String
    let count: Int
}

@MainActor
private final class PetView: NSView {
    struct Look: Equatable {
        var legs = Sprite.stand
        var blinking = false
        var smiling = false
        /// ハートの浮かび具合（0〜1。nil は出していない）
        var heart: CGFloat?
        var facingLeft = false
        var lift: CGFloat = 0
        var attention: Attention?
        var unread: Unread?
        /// 吹き出しが上下に揺れる量
        var bubbleLift: CGFloat = 0
    }

    var look = Look() { didSet { if look != oldValue { needsDisplay = true } } }
    var onClick: () -> Void = {}

    override var isFlipped: Bool { true }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func mouseDown(with event: NSEvent) { onClick() }

    override func draw(_ dirtyRect: NSRect) {
        func paint(_ rows: [String], left: CGFloat, top: CGFloat, dot: CGFloat, alpha: CGFloat = 1) {
            for (y, row) in rows.enumerated() {
                for (x, c) in row.enumerated() {
                    guard let color = Sprite.colors[c] else { continue }
                    color.withAlphaComponent(alpha).setFill()
                    // 元の絵は右を見ているので、左を向くときは左右を返す
                    let px = left + CGFloat(x) * dot
                    NSRect(x: look.facingLeft ? bounds.width - px - dot : px, y: top + CGFloat(y) * dot, width: dot, height: dot).fill()
                }
            }
        }
        let face = look.smiling ? Sprite.smile : look.blinking ? Sprite.blink : Sprite.eyes
        paint(Sprite.head + face + Sprite.chinAndBody + look.legs, left: sideRoom, top: (topRoom - look.lift).rounded(), dot: dot)
        if let t = look.heart {
            // 顔の横から頭の上まで浮かび、終わりのほうで消えていく
            let left = sideRoom + CGFloat(Sprite.width) * dot
            paint(Sprite.heart, left: left, top: (bubbleRoom + (hopRoom + 3 * dot) * (1 - t)).rounded(), dot: 3, alpha: min(1, (1 - t) * 2.5))
        }
        if let a = look.attention { drawBubble(a) }
        if let u = look.unread { drawBadge(u.count) }
    }

    /// 顔の横の、まだ読んでいない返答の件数（青い丸）
    private func drawBadge(_ count: Int) {
        let text = NSAttributedString(string: count > 9 ? "9+" : "\(count)", attributes: [
            .font: NSFont.systemFont(ofSize: 12, weight: .bold), .foregroundColor: NSColor.white,
        ])
        let size: CGFloat = 20
        let box = NSRect(x: bounds.width - sideRoom - size / 2 - 4, y: (topRoom - 6 - look.lift).rounded(), width: size, height: size)
        NSColor.white.setFill()
        NSBezierPath(ovalIn: box.insetBy(dx: -1.5, dy: -1.5)).fill()
        NSColor(red: 0x2f / 255, green: 0x7f / 255, blue: 0xe0 / 255, alpha: 1).setFill()
        NSBezierPath(ovalIn: box).fill()
        let t = text.size()
        text.draw(at: NSPoint(x: box.midX - t.width / 2, y: box.midY - t.height / 2))
    }

    /// 頭の上の吹き出し。オフィスの Claude と同じ絵文字を出す
    private func drawBubble(_ a: Attention) {
        let size = NSSize(width: 30, height: 26)
        let box = NSRect(x: (bounds.width - size.width) / 2, y: (topRoom - size.height - 8 - look.bubbleLift - look.lift).rounded(), width: size.width, height: size.height)
        NSColor.white.setFill()
        NSBezierPath(roundedRect: box, xRadius: 8, yRadius: 8).fill()
        let tail = NSBezierPath()
        tail.move(to: NSPoint(x: box.midX - 6, y: box.maxY - 1))
        tail.line(to: NSPoint(x: box.midX, y: box.maxY + 6))
        tail.line(to: NSPoint(x: box.midX + 6, y: box.maxY - 1))
        tail.close()
        tail.fill()
        let text = NSAttributedString(string: a.emoji, attributes: [.font: NSFont.systemFont(ofSize: 16)])
        let t = text.size()
        text.draw(at: NSPoint(x: box.midX - t.width / 2, y: box.midY - t.height / 2))
    }

    override func isAccessibilityElement() -> Bool { true }
    override func accessibilityRole() -> NSAccessibility.Role? { .button }
    override func accessibilityLabel() -> String? {
        if let u = look.unread { return "Claudeくん（未読の返答が\(u.count)件。「\(u.title)」を開く）" }
        guard let a = look.attention else { return "Claudeくん（オフィスを開く）" }
        return "Claudeくん（\(a.label)など、対応待ちが\(a.count)件。オフィスを開く）"
    }
    override func accessibilityPerformPress() -> Bool {
        onClick()
        return true
    }
}

@MainActor
final class Pet {
    private enum Mode { case walk, rest }

    private let panel: NSPanel
    private let view: PetView
    private var timer: Timer?
    private var mode = Mode.walk
    private var modeEnds = Date()
    private var direction: CGFloat = 1
    private var x: CGFloat = 0
    private var hopStart: Date?
    private var last = Date()
    /// マウスが乗り始めた時刻（乗っていなければ nil）
    private var hoverStart: Date?

    /// 対応待ちの Claude がいれば、頭の上に吹き出しを出す。新しく出たときは跳ねて知らせる
    var attention: Attention? {
        didSet {
            if let attention, attention.state != oldValue?.state, panel.isVisible { hop() }
        }
    }

    /// まだ読んでいない返答。残っているあいだは印を出し続け、新しく届いたときは跳ねて知らせる
    var unread: Unread? {
        didSet {
            if let unread, unread.count > (oldValue?.count ?? 0), panel.isVisible { hop() }
        }
    }

    /// 体の見えている範囲（オフィスが広がり始める・縮んでいく先）
    var bodyFrame: NSRect {
        var f = panel.frame.insetBy(dx: sideRoom, dy: 0)
        f.size.height -= topRoom
        return f
    }

    init(menu: NSMenu, onClick: @escaping () -> Void) {
        let size = NSSize(width: CGFloat(Sprite.width) * dot + sideRoom * 2, height: CGFloat(Sprite.rows) * dot + topRoom)
        view = PetView(frame: NSRect(origin: .zero, size: size))
        view.onClick = onClick
        view.menu = menu // 右クリック
        // 触っても、今使っているアプリから入力を奪わない
        panel = NSPanel(contentRect: view.frame, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        panel.title = "Claudeくん"
        panel.contentView = view
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = false
        panel.hidesOnDeactivate = false
        panel.canHide = false
        panel.level = .floating
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        if let area = Self.area { x = area.midX }
    }

    /// 歩ける範囲（Dock とメニューバーを除いた、メインの画面）
    private static var area: NSRect? { NSScreen.screens.first?.visibleFrame }

    func show(hopping: Bool = false) {
        last = Date()
        hoverStart = nil
        if hopping { hop() }
        step()
        panel.orderFrontRegardless()
        timer?.invalidate()
        let t = Timer(timeInterval: 1 / 24, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.step() }
        }
        t.tolerance = 0.01
        RunLoop.main.add(t, forMode: .common) // メニューを開いている間も歩く
        timer = t
    }

    func hide() {
        timer?.invalidate()
        timer = nil
        panel.orderOut(nil)
    }

    /// ぴょんと1回跳ねる。その間は歩かない
    func hop() {
        hopStart = Date()
        mode = .rest
        modeEnds = Date().addingTimeInterval(1)
    }

    private func step() {
        guard let area = Self.area else { return }
        let now = Date()
        let dt = CGFloat(min(now.timeIntervalSince(last), 0.1))
        last = now
        // 自分のほうが歩いて動くので、出入りの通知ではなく毎回マウスの位置を見る（許可は要らない）
        if panel.isVisible, bodyFrame.contains(NSEvent.mouseLocation) {
            if hoverStart == nil {
                hoverStart = now
                hop()
            }
            modeEnds = now.addingTimeInterval(0.6) // 乗っているあいだは立ち止まり、離れたら少しして歩き出す
        } else {
            hoverStart = nil
        }
        if now >= modeEnds {
            // 歩く・立ち止まるをでたらめな長さで繰り返す。立ち止まったあとは、ときどき向きを変える
            if mode == .walk {
                mode = .rest
                modeEnds = now.addingTimeInterval(.random(in: 1.5...4))
            } else {
                mode = .walk
                modeEnds = now.addingTimeInterval(.random(in: 4...12))
                if Bool.random() { direction = -direction }
            }
        }

        var look = PetView.Look()
        let clock = now.timeIntervalSinceReferenceDate
        if mode == .walk {
            x += direction * walkSpeed * dt
            let open = Int(clock / 0.18) % 2 == 0
            look.legs = open ? Sprite.stepOpen : Sprite.stepClosed
            look.lift = open ? 0 : dot / 2
        }
        let right = area.maxX - panel.frame.width
        if x <= area.minX { direction = 1 }
        if x >= right { direction = -1 }
        x = min(max(x, area.minX), max(right, area.minX))

        look.facingLeft = direction < 0
        look.attention = attention
        look.unread = unread
        if attention != nil { look.bubbleLift = Int(clock / 0.5) % 2 == 0 ? 0 : 2 }
        look.blinking = clock.truncatingRemainder(dividingBy: 3.4) < 0.14
        if let start = hoverStart {
            look.smiling = true
            // その場で足踏みして弾みながら、ハートを浮かべる。置きっぱなしでずっと続かないよう、3つ浮かべたら笑って待つ
            let t = now.timeIntervalSince(start)
            if t < 3 {
                look.heart = CGFloat(t.truncatingRemainder(dividingBy: 1))
                let up = Int(t / 0.15) % 2 == 0
                look.legs = up ? Sprite.stepClosed : Sprite.stand
                look.lift = up ? dot : 0
            }
        }
        if let start = hopStart {
            let t = now.timeIntervalSince(start) / 0.3
            if t >= 1 { hopStart = nil } else { look.lift = sin(t * .pi) * (hopRoom - 2) }
        }
        view.look = look
        panel.setFrameOrigin(NSPoint(x: x.rounded(), y: area.minY))
    }
}
