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
    ]
    static let rows = head.count + eyes.count + chinAndBody.count + stand.count
}
