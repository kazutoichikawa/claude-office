// アプリのアイコン（紫の角丸に 🏢）を PNG で書き出す：swift icon.swift <出力先> <px>
import AppKit

let px = Int(CommandLine.arguments[2])!
let s = CGFloat(px)
let rep = NSBitmapImageRep(
    bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px, bitsPerSample: 8, samplesPerPixel: 4,
    hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
NSColor(red: 0x7c / 255, green: 0x6c / 255, blue: 1, alpha: 1).setFill()
let box = NSRect(x: 0, y: 0, width: s, height: s).insetBy(dx: s * 0.1, dy: s * 0.1)
NSBezierPath(roundedRect: box, xRadius: s * 0.18, yRadius: s * 0.18).fill()
let text = NSAttributedString(string: "🏢", attributes: [.font: NSFont.systemFont(ofSize: s * 0.5)])
let size = text.size()
text.draw(at: NSPoint(x: (s - size.width) / 2, y: (s - size.height) / 2))
try rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
