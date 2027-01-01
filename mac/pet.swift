// 画面の下を歩く Claude くん。ときどき仕事や遊びをする（acts.swift）。透明な小さいウインドウを動かして歩かせる。体のクリックで onClick、まわりの吹き出しのクリックで onBubble を呼ぶ
import AppKit

private let dot: CGFloat = 4 // ドット絵の1マス（pt）
private let hopRoom: CGFloat = 16 // 跳ねるための頭の上の余白
private let heartRoom: CGFloat = 34 // 頭の上まで浮かぶハートのための余白
private let topRoom = heartRoom + hopRoom
private let sideRoom: CGFloat = 4 * dot // 横に浮かぶハートのための左右の余白
private let bodySize = NSSize(width: CGFloat(Sprite.width) * dot, height: CGFloat(Sprite.rows) * dot)
private let stageWidth: CGFloat = 200 // 仕事や遊びの小道具まで入るウインドウの幅（pt）。透明なところは、クリックが下へ抜ける
private let actGap: ClosedRange<TimeInterval> = 180...420 // 仕事や遊びを始める間隔（秒）。ならすと5分に1回
private let walkSpeed: CGFloat = 36 // 1秒に進む量（pt）
private let leapHeight: CGFloat = 110 // オフィスを開くと飛び上がり、閉じると降りてくる高さ（pt）
private let riseTime: TimeInterval = 0.22 // 飛び上がって消えるまで（秒）
private let fallTime: TimeInterval = 0.32 // 降りてきて着地するまで（秒）

/// まわりに出す吹き出し1つ＝対応が要る、またはまだ読んでいない返答があるセッション1つ（GET /api/attention）
struct PetItem: Decodable, Equatable {
    let sessionId: String
    let title: String
    let kind: String
    /// 対応が要るときの絵文字（未読なら nil）
    let emoji: String?
    let label: String
    /// Claude Desktop で開くリンク。無ければオフィスを開く
    let url: String?
}

/// 吹き出しの並べ方。体を囲む半円に、頭の上から左右へ交互に置く。いっぱいになったら、ひと回り外の半円へ
private enum Ring {
    /// 吹き出しのドット絵の1マス（pt）と、枠を含めたマスの数
    static let cell: CGFloat = 3
    static let cols = 11, rows = 9
    static let bubble = NSSize(width: CGFloat(cols) * cell, height: CGFloat(rows) * cell)
    /// 半円ごとの、横・縦の半径と、並べられる数
    static let rings: [(rx: CGFloat, ry: CGFloat, slots: Int)] = [(54, 62, 5), (94, 98, 9)]
    static let capacity = rings.reduce(0) { $0 + $1.slots }

    static func ringCount(_ count: Int) -> Int {
        var left = count, n = 0
        for ring in rings where left > 0 {
            left -= ring.slots
            n += 1
        }
        return n
    }

    /// 体の中心から見た、吹き出しの中心の位置（上が正）
    static func offsets(_ count: Int) -> [CGPoint] {
        var out: [CGPoint] = []
        for ring in rings {
            let n = min(count - out.count, ring.slots)
            guard n > 0 else { break }
            // 1つなら真上。増えるほど左右へ広がり、いっぱいで真横まで囲む
            let gap = CGFloat.pi / CGFloat(ring.slots - 1)
            let angles = (0..<n).map { CGFloat.pi / 2 + (CGFloat($0) - CGFloat(n - 1) / 2) * gap }
            out += angles.sorted { abs($0 - .pi / 2) < abs($1 - .pi / 2) }.map { CGPoint(x: cos($0) * ring.rx, y: sin($0) * ring.ry) }
        }
        return out
    }

    /// 体と吹き出しがすべて入る大きさ（歩いて、画面の端で折り返すところ）
    static func reach(_ count: Int) -> NSSize {
        let base = NSSize(width: bodySize.width + sideRoom * 2, height: bodySize.height + topRoom)
        let n = ringCount(count)
        guard n > 0 else { return base }
        let ring = rings[n - 1]
        return NSSize(
            width: max(base.width, (ring.rx + bubble.width / 2 + 4) * 2),
            height: max(base.height, bodySize.height / 2 + ring.ry + bubble.height / 2 + hopRoom + 4))
    }

    static func windowSize(_ count: Int) -> NSSize {
        let size = reach(count)
        return NSSize(width: max(size.width, stageWidth), height: size.height)
    }
}

@MainActor
private final class PetView: NSView {
    struct Look: Equatable {
        var legs = Sprite.stand
        var blinking = false
        var smiling = false
        /// ハートの浮かび具合（0〜1。nil は出していない）
        var heart: CGFloat?
        /// 仕事や遊びをしているときの姿
        var act: ActFrame?
        var facingLeft = false
        var lift: CGFloat = 0
        var items: [PetItem] = []
        /// 吹き出しを1つおきに上下に揺らす
        var bubbleBeat = false
    }

    var look = Look() { didSet { if look != oldValue { needsDisplay = true } } }
    var onClick: () -> Void = {}
    var onBubble: (PetItem) -> Void = { _ in }

    override var isFlipped: Bool { true }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func mouseDown(with event: NSEvent) {
        let p = convert(event.locationInWindow, from: nil)
        // 手前（あとから描いたもの）を先に見る
        if let i = bubbleRects.lastIndex(where: { $0.contains(p) }) {
            if isMore(i) { onClick() } else { onBubble(look.items[i]) }
        } else {
            onClick()
        }
    }

    /// 体の左上（ウインドウの横の中央・下端に立つ）
    private var bodyOrigin: NSPoint { NSPoint(x: (bounds.width - bodySize.width) / 2, y: bounds.height - bodySize.height) }

    /// 吹き出しの位置
    var bubbleRects: [NSRect] {
        let center = NSPoint(x: bounds.midX, y: bounds.height - bodySize.height / 2)
        return Ring.offsets(look.items.count).enumerated().map { i, o in
            let beat: CGFloat = look.bubbleBeat == (i % 2 == 0) ? 1 : -1
            return NSRect(
                x: (center.x + o.x - Ring.bubble.width / 2).rounded(),
                y: (min(center.y - o.y - look.lift + beat, bounds.height - Ring.bubble.height / 2 - 1) - Ring.bubble.height / 2).rounded(),
                width: Ring.bubble.width, height: Ring.bubble.height)
        }
    }

    /// 並べきれないときの最後の1つ（残りの数を出し、押すとオフィスを開く）
    private func isMore(_ i: Int) -> Bool { look.items.count > Ring.capacity && i == Ring.capacity - 1 }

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
        func paint(_ props: [Prop], top: CGFloat) {
            for p in props { paint(p.rows, left: bodyOrigin.x + p.x * dot, top: top + (p.y * dot).rounded(), dot: dot, alpha: p.alpha) }
        }
        let face = look.act?.face ?? (look.smiling ? Sprite.smile : look.blinking ? Sprite.blink : Sprite.eyes)
        let top = (bodyOrigin.y - look.lift).rounded()
        paint(look.act?.back ?? [], top: bodyOrigin.y)
        paint(Sprite.head + face + Sprite.chinAndBody + look.legs, left: bodyOrigin.x, top: top, dot: dot)
        paint(look.act?.worn ?? [], top: top)
        paint(look.act?.front ?? [], top: bodyOrigin.y)
        for (i, rect) in bubbleRects.enumerated() { drawBubble(i, rect) }
        if let t = look.heart {
            // 顔の横から頭の上まで浮かび、終わりのほうで消えていく
            let left = bodyOrigin.x + bodySize.width
            paint(Sprite.heart, left: left, top: (bodyOrigin.y - hopRoom + (hopRoom + 3 * dot) * (1 - t)).rounded(), dot: 3, alpha: min(1, (1 - t) * 2.5))
        }
    }

    /// 吹き出し1つ（ドット絵）。対応が要るものはオフィスの Claude と同じ印、未読の返答は点4つ「....」。しっぽは体のほうへ向ける
    private func drawBubble(_ i: Int, _ box: NSRect) {
        let item = look.items[i]
        let cell = Ring.cell, cols = Ring.cols, rows = Ring.rows
        func fill(_ c: Character, _ x: Int, _ y: Int, _ w: Int = 1, _ h: Int = 1) {
            Sprite.colors[c]?.setFill()
            NSRect(x: box.minX + CGFloat(x) * cell, y: box.minY + CGFloat(y) * cell, width: CGFloat(w) * cell, height: CGFloat(h) * cell).fill()
        }
        // 角を1マス欠いた枠と、白い中身
        fill("k", 1, 0, cols - 2, rows)
        fill("k", 0, 1, cols, rows - 2)
        fill("w", 1, 1, cols - 2, rows - 2)

        // しっぽ：体の中心へ向かう線が縁を横切るところに付ける。先へ行くほど細い
        let dx = bounds.midX - box.midX, dy = bounds.height - bodySize.height / 2 - look.lift - box.midY
        if abs(dy) * box.width >= abs(dx) * box.height {
            let x = cols / 2 + min(3, max(-3, Int((dx / max(abs(dy), 1) * box.height / 2 / cell).rounded())))
            let down = dy > 0
            fill("w", x - 1, down ? rows - 1 : 0, 3, 1)
            fill("k", x - 1, down ? rows : -1, 3, 1)
            fill("w", x, down ? rows : -1)
            fill("k", x, down ? rows + 1 : -2)
        } else {
            let y = rows / 2 + min(2, max(-2, Int((dy / max(abs(dx), 1) * box.width / 2 / cell).rounded())))
            let right = dx > 0
            fill("w", right ? cols - 1 : 0, y - 1, 1, 3)
            fill("k", right ? cols : -1, y - 1, 1, 3)
            fill("w", right ? cols : -1, y)
            fill("k", right ? cols + 1 : -2, y)
        }

        if item.kind == "unread", !isMore(i) {
            for n in 0..<4 { fill("k", 2 + n * 2, rows / 2) }
            return
        }
        let glyph = isMore(i) ? Glyph.text("+\(min(99, look.items.count - Ring.capacity + 1))") : Glyph.marks[item.emoji ?? ""] ?? Glyph.marks["❗"]!
        let g = Glyph.dot
        let left = (box.midX - CGFloat(glyph[0].count) * g / 2).rounded(), top = (box.midY - CGFloat(glyph.count) * g / 2).rounded()
        for (y, row) in glyph.enumerated() {
            for (x, c) in row.enumerated() {
                guard let color = Sprite.colors[c] else { continue }
                color.setFill()
                NSRect(x: left + CGFloat(x) * g, y: top + CGFloat(y) * g, width: g, height: g).fill()
            }
        }
    }

    override func isAccessibilityElement() -> Bool { true }
    override func accessibilityRole() -> NSAccessibility.Role? { .button }
    override func accessibilityLabel() -> String? {
        if look.items.isEmpty { return "Claudeくん（オフィスを開く）" }
        return "Claudeくん（対応待ち・未読が\(look.items.count)件。オフィスを開く）"
    }
    /// 吹き出しは、読み上げでは「アクション」として1つずつ開ける
    override func accessibilityCustomActions() -> [NSAccessibilityCustomAction]? {
        look.items.map { item in
            NSAccessibilityCustomAction(name: "\(item.label)「\(item.title)」を開く") { [weak self] in
                MainActor.assumeIsolated { self?.onBubble(item) }
                return true
            }
        }
    }
    override func accessibilityPerformPress() -> Bool {
        onClick()
        return true
    }
}

@MainActor
final class Pet {
    private enum Mode: Equatable { case walk, rest, act(Act) }

    private let panel: NSPanel
    private let view: PetView
    private var timer: Timer?
    private var mode = Mode.walk
    private var modeEnds = Date()
    private var direction: CGFloat = 1
    /// 体の中心の横の位置
    private var x: CGFloat = 0
    private var hopStart: Date?
    private var actStart = Date()
    /// 次の仕事や遊びを始める時刻（過ぎたら、次に立ち止まったあとに始める）
    private var nextAct = Date().addingTimeInterval(.random(in: actGap))
    /// 前にした仕事や遊び（続けて同じものにしない）
    private var lastAct: Act?
    /// スノーボードで跳んでいる高さ（pt）
    private var jump: CGFloat = 0
    /// いまのコマ送りが細かいか
    private var isSmooth = false
    /// オフィスを開く・閉じるときに、飛び上がり・降り始めた時刻（宙にいなければ nil）
    private var leapStart: Date?
    /// 飛び上がったまま消えるところ（オフィスが開いた）
    private var leaving = false
    private var last = Date()
    /// マウスが乗り始めた時刻（乗っていなければ nil）
    private var hoverStart: Date?

    /// まわりの吹き出し（対応が要る・未読のセッション1つに1つ）。新しく増えたときは跳ねて知らせる
    var items: [PetItem] = [] {
        didSet {
            guard items != oldValue else { return }
            let known = Set(oldValue.map { $0.sessionId + $0.label })
            if panel.isVisible, items.contains(where: { !known.contains($0.sessionId + $0.label) }) { hop() }
            // 増減で大きさが変わっても、体の位置は動かさない
            panel.setContentSize(Ring.windowSize(items.count))
            place()
        }
    }

    /// 画面に出ているか（オフィスを開いて、飛び上がって消えるところは除く）
    var isOut: Bool { panel.isVisible && !leaving }

    /// 体の見えている範囲
    private var bodyFrame: NSRect {
        NSRect(x: panel.frame.midX - bodySize.width / 2, y: panel.frame.minY, width: bodySize.width, height: bodySize.height)
    }

    init(menu: NSMenu, onClick: @escaping () -> Void, onBubble: @escaping (PetItem) -> Void) {
        view = PetView(frame: NSRect(origin: .zero, size: Ring.windowSize(0)))
        view.onClick = onClick
        view.onBubble = onBubble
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

    /// landing なら、上から降りてくる（オフィスを閉じたとき）
    func show(landing: Bool = false) {
        leaving = false
        leapStart = nil
        panel.alphaValue = 1
        panel.ignoresMouseEvents = false
        last = Date()
        hoverStart = nil
        if landing { leap() }
        step()
        panel.orderFrontRegardless()
        run()
    }

    /// ポンっと飛び上がり、いちばん高いところで消える（オフィスを開いたとき）。オフィスは待たずに出る
    func leave() {
        guard panel.isVisible, !leaving else { return }
        leaving = true
        panel.ignoresMouseEvents = true
        leap()
        guard leapStart != nil else { return hide() }
        run()
    }

    /// 飛び上がり（leaving）か、降りてくる動きを始める
    private func leap() {
        guard !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion else { return }
        leapStart = Date()
        hopStart = nil
        mode = .rest
        modeEnds = Date().addingTimeInterval(1)
    }

    /// 宙にいるあいだと、速く動く遊びのあいだは、コマ送りを細かくする
    private var needsSmooth: Bool {
        if case .act(let act) = mode, act.isFast { return true }
        return leapStart != nil
    }

    /// コマ送りを始める
    private func run() {
        timer?.invalidate()
        isSmooth = needsSmooth
        let t = Timer(timeInterval: isSmooth ? 1 / 60 : 1 / 24, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.step() }
        }
        t.tolerance = isSmooth ? 0 : 0.01
        RunLoop.main.add(t, forMode: .common) // メニューを開いている間も歩く
        timer = t
    }

    private func hide() {
        timer?.invalidate()
        timer = nil
        leapStart = nil
        leaving = false
        panel.orderOut(nil)
    }

    /// 飛び上がり・降りてくる動きを1コマ進める。返すのは、終わって消えたか
    private func stepLeap(_ now: Date) -> Bool {
        guard let start = leapStart else { return false }
        let t = now.timeIntervalSince(start) / (leaving ? riseTime : fallTime)
        if leaving {
            // 上がりながら、後半で薄くなる
            if t >= 1 {
                hide()
                return true
            }
            panel.alphaValue = min(1, 2 - 2 * t)
        } else {
            panel.alphaValue = min(1, t * 4) // 降り始めに、ふっと現れる
            guard t >= 1 else { return false }
            leapStart = nil
            run()
        }
        return false
    }

    /// 地面からの高さ（投げ上げたときと同じ動き）
    private var height: CGFloat {
        guard let start = leapStart else { return jump }
        let t = min(1, Date().timeIntervalSince(start) / (leaving ? riseTime : fallTime))
        return leapHeight * (leaving ? t * (2 - t) : 1 - t * t)
    }

    /// ぴょんと1回跳ねる。その間は歩かない
    func hop() {
        hopStart = Date()
        mode = .rest
        modeEnds = Date().addingTimeInterval(1)
    }

    /// 仕事や遊びを1つ始める。小道具が画面の端で切れないよう、画面の中央のほうを向く
    private func startAct(_ now: Date, _ area: NSRect) {
        // 「視差効果を減らす」のときは、速く動く遊びはしない
        let calm = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        guard let act = Act.allCases.filter({ $0 != lastAct && !(calm && $0.isFast) }).randomElement() else { return }
        lastAct = act
        actStart = now
        nextAct = now.addingTimeInterval(act.length + .random(in: actGap))
        mode = .act(act)
        modeEnds = now.addingTimeInterval(act.length)
        direction = x < area.midX ? 1 : -1
    }

    private func step() {
        guard let area = Self.area else { return }
        let now = Date()
        let dt = CGFloat(min(now.timeIntervalSince(last), 0.1))
        last = now
        if stepLeap(now) { return }
        // 自分のほうが歩いて動くので、出入りの通知ではなく毎回マウスの位置を見る（許可は要らない）
        if panel.isVisible, leapStart == nil, bodyFrame.contains(NSEvent.mouseLocation) {
            if hoverStart == nil {
                hoverStart = now
                hop()
            }
            modeEnds = now.addingTimeInterval(0.6) // 乗っているあいだは立ち止まり、離れたら少しして歩き出す
        } else {
            hoverStart = nil
            // 吹き出しを押しやすいように、乗っているあいだは立ち止まる
            let mouse = panel.convertPoint(fromScreen: NSEvent.mouseLocation)
            let p = view.convert(mouse, from: nil)
            if panel.isVisible, view.bubbleRects.contains(where: { $0.contains(p) }) {
                mode = .rest
                modeEnds = now.addingTimeInterval(0.6)
            }
        }
        if now >= modeEnds {
            // 歩く・立ち止まるをでたらめな長さで繰り返す。立ち止まったあとは、ときどき向きを変える。間が空いていれば、仕事や遊びを始める
            if mode != .rest {
                mode = .rest
                modeEnds = now.addingTimeInterval(.random(in: 1.5...4))
            } else if hoverStart == nil, now >= nextAct {
                startAct(now, area)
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
        jump = 0
        if case .act(let act) = mode {
            let frame = act.frame(at: now.timeIntervalSince(actStart))
            x += direction * act.speed * dt
            look.act = frame
            look.legs = frame.legs
            look.lift = frame.lift * dot
            jump = frame.jump
        }
        // 吹き出しも画面からはみ出さないところで折り返す
        let half = Ring.reach(items.count).width / 2
        let left = area.minX + half, right = max(area.maxX - half, left)
        if x <= left { direction = 1 }
        if x >= right { direction = -1 }
        // 吹き出しが増えて端からはみ出したときは、すっと内側へ寄る
        let glide = 240 * dt
        if x < left { x = min(left, x + glide) } else if x > right { x = max(right, x - glide) }

        look.facingLeft = direction < 0
        look.items = items
        look.bubbleBeat = !items.isEmpty && Int(clock / 0.5) % 2 == 0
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
        place()
        if isSmooth != needsSmooth { run() }
    }

    private func place() {
        guard let area = Self.area else { return }
        panel.setFrameOrigin(NSPoint(x: (x - panel.frame.width / 2).rounded(), y: (area.minY + height).rounded()))
    }
}
