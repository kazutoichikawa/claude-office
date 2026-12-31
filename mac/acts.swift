// 歩く Claude くん（pet.swift）が、ときどき始める仕事や遊び。経った秒数から、その瞬間の姿と小道具を決める。
// Claude くんには手が無いので、使うものはひとりでに浮いて動く
import AppKit

/// 小道具1つ。位置は体の左上からのマス（右が前。左を向くときは体ごと左右が返る）
struct Prop: Equatable {
    var rows: [String]
    var x: CGFloat
    var y: CGFloat
    var alpha: CGFloat = 1
}

/// ある瞬間の姿
struct ActFrame: Equatable {
    var legs = Sprite.stand
    /// nil ならいつもの目（まばたきもする）
    var face: [String]?
    /// 体を持ち上げる高さ（マス）
    var lift: CGFloat = 0
    /// 宙に跳んでいる高さ（pt）
    var jump: CGFloat = 0
    /// 地面に置いたもの（体の後ろ・手前）
    var back: [Prop] = []
    var front: [Prop] = []
    /// 体といっしょに動くもの（体の手前）
    var worn: [Prop] = []
}

enum Act: CaseIterable {
    case work, coffee, dj, basketball, snowboard

    /// 1回の長さ（秒）。コーヒーはひと口、シュートは1本、スノーボードは技をひと通り
    var length: TimeInterval {
        switch self {
        case .work: 14
        case .coffee: 10
        case .dj: 12
        case .basketball: Self.shotCycle
        case .snowboard: Self.rideCycle
        }
    }

    /// 進む速さ（1秒に進む pt）。その場でするものは 0
    var speed: CGFloat { self == .snowboard ? 80 : 0 }
    /// 動きが速いので、コマ送りを細かくする
    var isFast: Bool { self == .snowboard || self == .basketball }

    func frame(at t: TimeInterval) -> ActFrame {
        switch self {
        case .work: Self.work(t)
        case .coffee: Self.coffee(t)
        case .dj: Self.dj(t)
        case .basketball: Self.basketball(t)
        case .snowboard: Self.snowboard(t)
        }
    }

    private static func beat(_ t: TimeInterval, _ every: TimeInterval) -> Int { Int(t / every) }
    /// n 番目の、でたらめに見える 0〜1 の数（同じ n なら同じ）
    private static func noise(_ n: Int) -> CGFloat {
        let v = sin(Double(n) * 12.9898) * 43758.5453
        return CGFloat(v - v.rounded(.down))
    }
    /// 下から上へ浮かんで消えるもの。count 個を等しい間隔で出し続ける
    private static func rising(_ t: TimeInterval, count: Int, every life: TimeInterval, _ make: (_ serial: Int, _ p: CGFloat) -> Prop) -> [Prop] {
        (0..<count).compactMap { i in
            let s = t / life - Double(i) / Double(count)
            guard s >= 0 else { return nil }
            let p = CGFloat(s.truncatingRemainder(dividingBy: 1))
            var prop = make(Int(s) * count + i, p)
            prop.alpha = min(1, (1 - p) * 2)
            return prop
        }
    }
    private static func steam(_ t: TimeInterval, x: CGFloat, y: CGFloat) -> [Prop] {
        rising(t, count: 2, every: 1.6) { n, p in Prop(rows: ["w"], x: x + CGFloat(n % 2) + (p > 0.5 ? 1 : 0), y: (y - p * 4).rounded()) }
    }
    /// 浮いているものの、ゆっくりした上下（マス）
    private static func float(_ t: TimeInterval) -> CGFloat { (CGFloat(sin(t * 3.5)) * 2).rounded() / 4 }

    // MARK: 仕事：机でノートパソコンに向かう

    private static func work(_ t: TimeInterval) -> ActFrame {
        var f = ActFrame()
        // 小刻みに揺れながら進めては、少し考える
        let busy = t.truncatingRemainder(dividingBy: 3.5) < 2.8
        f.lift = busy && beat(t, 0.15) % 2 == 0 ? 0.5 : 0
        f.front = [
            Prop(rows: ["dddddddddddddddddddd", "bbbbbbbbbbbbbbbbbbbb", ".bb..............bb.", ".bb..............bb.", ".bb..............bb."], x: -4, y: 8),
            Prop(rows: ["gggggggg", "gggccggg", "GGGGGGGG"], x: 2, y: 5),
            Prop(rows: ["www.", "wwww", "www."], x: 13, y: 5),
        ] + steam(t, x: 13, y: 4)
        let code = ["nnn.cc", "vv.yyyy", "ccc", "hh.nnn", "yy.cc.v"]
        f.front += rising(t, count: 3, every: 2.4) { n, p in
            Prop(rows: [code[n % code.count]], x: n % 2 == 0 ? 12 : -7, y: (2 - p * 9).rounded())
        }
        return f
    }

    // MARK: コーヒー：お湯を注いでドリップし、できたら飲む

    private static func coffee(_ t: TimeInterval) -> ActFrame {
        var f = ActFrame()
        let brew: TimeInterval = 7
        let level = min(3, Int(t / brew * 4))
        f.front = [
            Prop(rows: ["dddddddddd", "bbbbbbbbbb", ".bb....bb.", ".bb....bb.", ".bb....bb."], x: 15, y: 8),
            Prop(rows: ["wwwwwww", ".wwbww.", "..www.."], x: 17, y: 2),
            Prop(rows: (0..<3).map { $0 >= 3 - level ? "gbbbbbg" : "g.....g" }, x: 17, y: 5),
        ]
        if t < brew {
            // 少しずつ、何回かに分けて注ぐ
            let pouring = t.truncatingRemainder(dividingBy: 1.75) < 1.25
            let up: CGFloat = pouring ? 0 : 1 - float(t)
            f.front.append(
                Prop(rows: [".GGG.....", "ggggg...g", "gggggg.g.", "ggggggg..", ".ggggg..."], x: 12, y: -3 - up))
            if pouring {
                f.front.append(Prop(rows: beat(t, 0.1) % 2 == 0 ? ["c", "W", "c", "W"] : ["W", "c", "W", "c"], x: 20, y: -1))
            }
            f.front += steam(t, x: 21, y: 1)
        } else {
            // ひと口飲んで、ほっとする
            let s = t - brew
            let sip = s > 0.9 && s < 2
            f.face = sip ? Sprite.blink : s >= 2 ? Sprite.smile : nil
            // カップは体の前に浮き、飲むときだけ口もとへ寄る
            let y: CGFloat = sip ? 4 : 6 + float(t)
            f.worn = [Prop(rows: ["wwww.", "wwwww", "wwww."], x: sip ? 7 : 11, y: y)]
            if !sip { f.front += steam(t, x: 12, y: 4) }
        }
        return f
    }

    // MARK: DJ：ヘッドホンをして皿を回す

    private static func dj(_ t: TimeInterval) -> ActFrame {
        var f = ActFrame()
        let half = 0.24 // 半拍
        let n = beat(t, half)
        f.lift = n % 2 == 0 ? 0 : 1
        f.face = n % 16 >= 10 ? Sprite.smile : nil
        f.worn = [Prop(rows: ["..vvvvvvvv..", ".v........v.", "v..........v", "hh........hh", "hh........hh", "hh........hh"], x: 0, y: -1)]
        // 台の前の、音に合わせて伸び縮みする明かり
        let bars = (0..<9).map { 1 + Int(noise(n * 9 + $0) * 3.99) }
        let lights = (0..<4).map { row in
            "GG" + bars.map { $0 >= 4 - row ? (row == 0 ? "h" : row == 1 ? "y" : "n") : "k" }.map { "\($0)G" }.joined() + "GG"
        }
        f.front = [Prop(rows: ["gggggggggggggggggggggg", "GGGGGGGGGGGGGGGGGGGGGG"] + lights, x: -5, y: 7)]
        // 回るレコード
        let shine = ["kwkkkkk", "kkkhhkw", "kkkkkwk", "wkhhkkk"][n % 4]
        let scratch: CGFloat = n % 16 < 4 ? CGFloat(n % 2) : 0 // ときどき、左の皿をこする
        f.front += [Prop(rows: [".kkkkk.", shine], x: -4 + scratch, y: 5), Prop(rows: [".kkkkk.", shine], x: 9, y: 5)]
        f.front += rising(t, count: 4, every: 2) { i, p in
            let c = ["c", "y", "h", "n"][i % 4]
            let note = [".xxxx", ".x..x", ".x..x", "xx.xx"].map { $0.replacingOccurrences(of: "x", with: c) }
            return Prop(rows: note, x: (i % 2 == 0 ? 13 : -7) + (p * 8).truncatingRemainder(dividingBy: 2).rounded(), y: (1 - p * 9).rounded())
        }
        return f
    }

    // MARK: バスケ：ドリブルして、ゴールに入れる

    private static let shotCycle: TimeInterval = 4.2

    private static func basketball(_ time: TimeInterval) -> ActFrame {
        var f = ActFrame()
        let t = time.truncatingRemainder(dividingBy: shotCycle)
        let size: CGFloat = 4 // ボールの大きさ（マス）
        let floor = CGFloat(Sprite.rows) - size
        let hoop: CGFloat = 20 // 輪の左端
        let held = CGPoint(x: 6, y: -5)
        let goal = CGPoint(x: hoop + 0.5, y: -5)
        var ball = CGPoint(x: 11, y: floor)
        func between(_ a: TimeInterval, _ b: TimeInterval) -> CGFloat { CGFloat((t - a) / (b - a)) }

        if t < 1.8 {
            // ドリブル：床に着いた瞬間に跳ね返り、上でゆっくり
            let p = CGFloat((t / 0.45).truncatingRemainder(dividingBy: 1))
            let up = 4 * p * (1 - p)
            ball.y = floor - up * 4
            f.legs = beat(t, 0.45) % 2 == 0 ? Sprite.stand : Sprite.stepOpen
        } else if t < 2.15 {
            // 頭の上に浮かせて、ねらう
            ball = CGPoint(x: held.x - 2 * (1 - min(1, between(1.8, 2))), y: held.y + float(t))
        } else if t < 3 {
            // 跳んで放る
            let p = between(2.15, 3)
            ball = CGPoint(x: held.x + (goal.x - held.x) * p, y: held.y - 24 * p * (1 - p))
            let j = min(1, p * 1.6)
            f.lift = (4 * j * (1 - j) * 4).rounded()
            f.legs = j < 1 ? Sprite.stepClosed : Sprite.stand
        } else if t < 3.35 {
            // 網を抜けて落ちる
            let p = between(3, 3.35)
            ball = CGPoint(x: goal.x, y: goal.y + (floor - goal.y) * p * p)
            f.face = Sprite.smile
        } else {
            // 跳ねながら戻ってくる。そのあいだ、喜んで跳ねる
            let p = between(3.35, shotCycle)
            let hop = (p * 2).truncatingRemainder(dividingBy: 1)
            ball = CGPoint(x: goal.x + (11 - goal.x) * p, y: floor - 4 * hop * (1 - hop) * (p < 0.5 ? 5 : 3))
            f.face = Sprite.smile
            f.lift = beat(t, 0.14) % 2 == 0 ? 1 : 0
        }
        // 支柱と板は奥、輪と網は手前（ボールが輪の中を通って見える）
        f.back = [
            Prop(rows: Array(repeating: "gg", count: 18), x: 28, y: -5),
            Prop(rows: ["ww", "ww", "wr", "wr", "wr", "ww", "ww"], x: 26, y: -8),
        ]
        let swish = t >= 3 && t < 3.5
        f.front = [
            Prop(rows: beat(time, 0.12) % 2 == 0 ? [".oo.", "obob", "oobo", ".oo."] : [".oo.", "oobo", "obob", ".oo."], x: (ball.x * 2).rounded() / 2, y: (ball.y * 2).rounded() / 2),
            Prop(rows: swish ? ["rrrrrr", "w.ww.w", "w.ww.w", ".w..w.", "w.ww.w"] : ["rrrrrr", "w.ww.w", ".w..w.", ".ww.w."], x: hoop, y: -3),
        ]
        return f
    }

    // MARK: スノーボード：滑りながら、グラトリのオーリー540とオーウェンを決める

    private static let rideCycle: TimeInterval = 8

    /// 時刻ごとの、板の向き（度。0 は先が前、正面を向く）・乗り方（1＝ノーズプレス、-1＝テールプレス）・跳ぶ高さ（pt）・沈み込み
    private struct Ride {
        var turn: CGFloat = 0
        var press: CGFloat = 0
        var jump: CGFloat = 0
        var crouch = false
    }

    private static func ride(_ t: TimeInterval) -> Ride {
        /// a〜b 秒のあいだの進み具合
        func p(_ a: TimeInterval, _ b: TimeInterval) -> CGFloat { CGFloat((t - a) / (b - a)) }
        func ease(_ v: CGFloat) -> CGFloat { v * v * (3 - 2 * v) }
        func arc(_ v: CGFloat) -> CGFloat { 4 * v * (1 - v) }
        switch t {
        // オーリー540：テールに乗って板をしならせ、弾いて跳び、1回転半して逆向きに降りる
        case 0.8..<1.15: return Ride(turn: -25 * p(0.8, 1.15), press: -0.7 * ease(p(0.8, 1.15)), crouch: true)
        case 1.15..<2.05:
            let v = p(1.15, 2.05)
            return Ride(turn: -25 + 565 * v, press: -0.7 * max(0, 1 - v * 4), jump: 66 * arc(v))
        case 2.05..<2.3: return Ride(turn: 540, crouch: true)
        case 2.3..<2.7: return Ride(turn: 540)
        // 板をずらして前を向き直す
        case 2.7..<3.2: return Ride(turn: 540 + 180 * ease(p(2.7, 3.2)))
        // オーウェン：ノーズに乗って270度回り、テールに乗り換えて、さらに270度回って逆向きに降りる
        case 3.8..<4.1: return Ride(press: ease(p(3.8, 4.1)), crouch: true)
        case 4.1..<5: return Ride(turn: 270 * p(4.1, 5), press: 1)
        case 5..<5.3: return Ride(turn: 270, press: 1 - 2 * ease(p(5, 5.3)), jump: 14 * arc(p(5, 5.3)))
        case 5.3..<6.2: return Ride(turn: 270 + 270 * p(5.3, 6.2), press: -1)
        case 6.2..<6.45: return Ride(turn: 540, press: -1 + ease(p(6.2, 6.45)), crouch: true)
        case 6.45..<6.9: return Ride(turn: 540)
        // 小さく跳んで前を向き直す
        case 6.9..<7.35: return Ride(turn: 540 + 180 * p(6.9, 7.35), jump: 22 * arc(p(6.9, 7.35)))
        default: return Ride()
        }
    }

    private static func snowboard(_ time: TimeInterval) -> ActFrame {
        var f = ActFrame()
        let r = ride(time.truncatingRemainder(dividingBy: rideCycle))
        f.jump = r.jump
        let angle = r.turn * .pi / 180
        let along = cos(angle), depth = sin(angle)
        let half: CGFloat = 9 // 板の長さの半分（マス）
        let side = abs(depth) * half * 0.2 // 手前や奥を向いた板の、画面での縦の幅の半分

        // 板：乗った側の端は雪に着き、反対の端が弓なりに上がる。白い板で、下の縁だけ暗い
        func rise(_ u: CGFloat) -> CGFloat { pow((half - (r.press < 0 ? -u : u)) / (half * 2), 1.5) * 6.5 * abs(r.press) }
        /// 板の一部をマスに置く（奥へ伸びた側は体の後ろ、残りは手前に描く）
        func board(behind: Bool) -> [Prop] {
            var cells: [Int: [Int: Character]] = [:]
            for i in stride(from: -half, through: half, by: 0.25) where (i * depth < -1.5) == behind {
                let x = Int((i * along - r.press * 4 * along + 5.5).rounded())
                let y = Int((11 - side - rise(i) + i * depth * 0.2).rounded())
                for w in abs(depth) > 0.7 ? -1...1 : 0...0 {
                    cells[y, default: [:]][x + w] = "w"
                    if cells[y + 1]?[x + w] == nil { cells[y + 1, default: [:]][x + w] = "k" }
                }
            }
            return cells.sorted { $0.key < $1.key }.map { y, row in
                let left = row.keys.min()!, right = row.keys.max()!
                return Prop(rows: [String((left...right).map { row[$0] ?? "." })], x: CGFloat(left), y: CGFloat(y))
            }
        }
        f.back = board(behind: true)
        f.front = board(behind: false)

        // 体：板の上に立ち、板といっしょに横へ回る
        f.lift = (2 + side + rise(r.press * 4)).rounded()
        f.legs = abs(along) > 0.6 ? Sprite.stepOpen : Sprite.stand
        if r.crouch {
            f.legs = ["..kk....kk.."]
            f.lift -= 1
        }
        let eighth = ((Int((r.turn / 45).rounded()) % 8) + 8) % 8
        f.face = [
            nil, Sprite.eyesTurned, Sprite.eyesSide, Sprite.faceBack, Sprite.faceBack, Sprite.faceBack,
            Sprite.eyesSide.map { String($0.reversed()) }, Sprite.eyesTurned.map { String($0.reversed()) },
        ][eighth]

        // 雪面と、板の後ろへ舞い上がる雪。プレスや着地のときは多めに上がる
        guard r.jump == 0 else { return f }
        f.back.insert(Prop(rows: [String(repeating: "W", count: 26)], x: -14, y: 12.5, alpha: 0.9), at: 0)
        let count = r.press != 0 || r.crouch || abs(depth) > 0.3 ? 14 : 7
        f.front += (0..<count).map { i in
            let s = time / 0.55 + Double(i) / Double(count)
            let p = CGFloat(s.truncatingRemainder(dividingBy: 1))
            let a = noise(Int(s) * 14 + i), b = noise(Int(s) * 14 + i + 500)
            return Prop(rows: a > 0.6 ? ["WW", "WW"] : ["W"], x: -4 - p * (4 + 6 * b), y: 12 - 4 * p * (1 - p) * (2 + 6 * a), alpha: 1 - p * 0.7)
        }
        return f
    }
}
