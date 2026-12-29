// 画面の下を歩く Claude くん。透明な小さいウインドウを動かして歩かせる。クリックで onClick を呼ぶ
import AppKit

private let dot: CGFloat = 4 // ドット絵の1マス（pt）
private let hopRoom: CGFloat = 16 // 跳ねるための頭の上の余白
private let walkSpeed: CGFloat = 36 // 1秒に進む量（pt）

/// ドット絵。頭と胴体は画面のアバター（src/game/world/sprites.ts の plain）と同じで、歩くための足を足した
private enum Sprite {
    static let width = 12
    static let head = ["...kkkkkk...", "..kppppppk..", ".kppppppppk."]
    static let eyes = [".kpwwppwwpk.", ".kpwkppwkpk."]
    static let blink = [".kppppppppk.", ".kpkkppkkpk."]
    static let chinAndBody = [
        ".kppppppppk.", "..kppppppk..",
        "...kPPPPk...", "..kPPPPPPk..", "..kPPPPPPk..", "..kPPPPPPk..",
    ]
    static let stand = ["...kPkkPk...", "...kk..kk..."]
    static let stepOpen = ["..kPk..kPk..", "..kk....kk.."]
    static let stepClosed = ["....kPPk....", "....kkkk...."]
    static let colors: [Character: NSColor] = [
        "k": NSColor(red: 0x14 / 255, green: 0x18 / 255, blue: 0x24 / 255, alpha: 1),
        "p": NSColor(red: 0xd9 / 255, green: 0x77 / 255, blue: 0x57 / 255, alpha: 1),
        "P": NSColor(red: 0x8d / 255, green: 0x4d / 255, blue: 0x39 / 255, alpha: 1),
        "w": .white,
    ]
    static let rows = head.count + eyes.count + chinAndBody.count + stand.count
}

@MainActor
private final class PetView: NSView {
    struct Look: Equatable {
        var legs = Sprite.stand
        var blinking = false
        var facingLeft = false
        var lift: CGFloat = 0
    }

    var look = Look() { didSet { if look != oldValue { needsDisplay = true } } }
    var onClick: () -> Void = {}

    override var isFlipped: Bool { true }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func mouseDown(with event: NSEvent) { onClick() }

    override func draw(_ dirtyRect: NSRect) {
        let rows = Sprite.head + (look.blinking ? Sprite.blink : Sprite.eyes) + Sprite.chinAndBody + look.legs
        for (y, row) in rows.enumerated() {
            // 元の絵は右を見ているので、左へ歩くときは左右を返す
            for (x, c) in (look.facingLeft ? Array(row.reversed()) : Array(row)).enumerated() {
                guard let color = Sprite.colors[c] else { continue }
                color.setFill()
                NSRect(x: CGFloat(x) * dot, y: hopRoom - look.lift + CGFloat(y) * dot, width: dot, height: dot).fill()
            }
        }
    }

    override func isAccessibilityElement() -> Bool { true }
    override func accessibilityRole() -> NSAccessibility.Role? { .button }
    override func accessibilityLabel() -> String? { "Claudeくん（オフィスを開く）" }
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

    /// 体の見えている範囲（オフィスが広がり始める・縮んでいく先）
    var bodyFrame: NSRect {
        var f = panel.frame
        f.size.height -= hopRoom
        return f
    }

    init(menu: NSMenu, onClick: @escaping () -> Void) {
        let size = NSSize(width: CGFloat(Sprite.width) * dot, height: CGFloat(Sprite.rows) * dot + hopRoom)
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
        look.blinking = clock.truncatingRemainder(dividingBy: 3.4) < 0.14
        if let start = hopStart {
            let t = now.timeIntervalSince(start) / 0.3
            if t >= 1 { hopStart = nil } else { look.lift = sin(t * .pi) * (hopRoom - 2) }
        }
        view.look = look
        panel.setFrameOrigin(NSPoint(x: x.rounded(), y: area.minY))
    }
}
