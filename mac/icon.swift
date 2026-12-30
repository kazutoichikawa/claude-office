// アプリのアイコン（生成りの角丸に Claude くん）を PNG で書き出す：icon <出力先> <px>
import AppKit

@main
enum Icon {
    static func main() throws {
        let px = Int(CommandLine.arguments[2])!
        let s = CGFloat(px)
        let rep = NSBitmapImageRep(
            bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px, bitsPerSample: 8, samplesPerPixel: 4,
            hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
        NSColor(red: 0xfa / 255, green: 0xf6 / 255, blue: 0xf1 / 255, alpha: 1).setFill()
        let box = NSRect(x: 0, y: 0, width: s, height: s).insetBy(dx: s * 0.1, dy: s * 0.1)
        NSBezierPath(roundedRect: box, xRadius: s * 0.18, yRadius: s * 0.18).fill()

        // 1マスを整数の px にして、どの大きさでもドットの角がにじまないようにする
        let rows = Sprite.head + Sprite.eyes + Sprite.chinAndBody + Sprite.stand
        let dot = max(1, (s * 0.047).rounded(.down))
        let left = ((s - CGFloat(Sprite.width) * dot) / 2).rounded(.down)
        let top = ((s + CGFloat(rows.count) * dot) / 2).rounded(.down)
        for (y, row) in rows.enumerated() {
            for (x, c) in row.enumerated() {
                guard let color = Sprite.colors[c] else { continue }
                color.setFill()
                NSRect(x: left + CGFloat(x) * dot, y: top - CGFloat(y + 1) * dot, width: dot, height: dot).fill()
            }
        }
        try rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
    }
}
