// Claude くんのドット絵（歩く姿 pet.swift と、アプリのアイコン icon.swift で使う）
import AppKit

/// ドット絵。頭と胴体は画面のアバター（src/game/world/sprites.ts の plain）と同じで、歩くための足を足した
enum Sprite {
    static let width = 12
    static let head = ["...kkkkkk...", "..kppppppk..", ".kppppppppk."]
    static let eyes = [".kpwwppwwpk.", ".kpwkppwkpk."]
    static let blink = [".kppppppppk.", ".kpkkppkkpk."]
    /// にっこり（^ ^）
    static let smile = [".kpkppppkpk.", ".kkpkppkpkk."]
    /// 横へ回るとき（スノーボード）の、斜め・真横・後ろ
    static let eyesTurned = [".kpppwwpwwk.", ".kpppwkpwkk."]
    static let eyesSide = [".kppppppwwk.", ".kppppppwkk."]
    static let faceBack = [".kppppppppk.", ".kppppppppk."]
    /// うれしいときに頭の横から浮かぶハート
    static let heart = ["hh.hh", "hhhhh", ".hhh.", "..h.."]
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
        "h": NSColor(red: 0xff / 255, green: 0x5d / 255, blue: 0x7d / 255, alpha: 1),
        "r": NSColor(red: 0xe0 / 255, green: 0x4a / 255, blue: 0x3a / 255, alpha: 1),
        "b": NSColor(red: 0x5a / 255, green: 0x3a / 255, blue: 0x28 / 255, alpha: 1),
        "s": NSColor(red: 0xf6 / 255, green: 0xb7 / 255, blue: 0x7c / 255, alpha: 1),
        "t": NSColor(red: 0x2f / 255, green: 0x9e / 255, blue: 0x8f / 255, alpha: 1),
        // ここから下は、仕事や遊びの小道具（acts.swift）で使う
        "g": NSColor(red: 0x9a / 255, green: 0xa3 / 255, blue: 0xb8 / 255, alpha: 1),
        "G": NSColor(red: 0x3a / 255, green: 0x41 / 255, blue: 0x58 / 255, alpha: 1),
        "c": NSColor(red: 0x6f / 255, green: 0xd3 / 255, blue: 0xf5 / 255, alpha: 1),
        "W": NSColor(red: 0xcf / 255, green: 0xe8 / 255, blue: 0xfb / 255, alpha: 1),
        "y": NSColor(red: 0xff / 255, green: 0xd2 / 255, blue: 0x4a / 255, alpha: 1),
        "n": NSColor(red: 0x5f / 255, green: 0xd3 / 255, blue: 0x8a / 255, alpha: 1),
        "v": NSColor(red: 0x9b / 255, green: 0x7b / 255, blue: 0xff / 255, alpha: 1),
        "o": NSColor(red: 0xf0 / 255, green: 0x88 / 255, blue: 0x3a / 255, alpha: 1),
        "d": NSColor(red: 0xb5 / 255, green: 0x7a / 255, blue: 0x48 / 255, alpha: 1),
    ]
    static let rows = head.count + eyes.count + chinAndBody.count + stand.count
}

/// 吹き出しの中の印。オフィスの画面（src/components/floor/pixelMarks.ts）と同じ絵
enum Glyph {
    static let dot: CGFloat = 2
    static let marks: [String: [String]] = [
        "🙋": ["s...bbb..", "s..bbbbb.", "s..bkskb.", "ss..sss..", ".tttttt..", "..tttttt.", "...ttttt.", "...ttttt."],
        "❓": [".rrrr.", "rr..rr", "....rr", "...rr.", "..rr..", "..rr..", "......", "..rr..", "..rr.."],
        "❗": ["rr", "rr", "rr", "rr", "rr", "rr", "..", "rr", "rr"],
    ]
    private static let digits: [Character: [String]] = [
        "+": ["...", ".k.", "kkk", ".k.", "..."],
        "0": ["kkk", "k.k", "k.k", "k.k", "kkk"], "1": [".k.", "kk.", ".k.", ".k.", "kkk"],
        "2": ["kkk", "..k", "kkk", "k..", "kkk"], "3": ["kkk", "..k", "kkk", "..k", "kkk"],
        "4": ["k.k", "k.k", "kkk", "..k", "..k"], "5": ["kkk", "k..", "kkk", "..k", "kkk"],
        "6": ["kkk", "k..", "kkk", "k.k", "kkk"], "7": ["kkk", "..k", "..k", ".k.", ".k."],
        "8": ["kkk", "k.k", "kkk", "k.k", "kkk"], "9": ["kkk", "k.k", "kkk", "..k", "kkk"],
    ]
    /// 数字と + を横に並べる
    static func text(_ s: String) -> [String] {
        (0..<5).map { y in s.compactMap { digits[$0]?[y] }.joined(separator: ".") }
    }
}
