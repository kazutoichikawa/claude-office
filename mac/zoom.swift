// Claude くんの位置からオフィスが広がる・縮むアニメーション。
// 本物のウインドウの大きさを少しずつ変えると中の画面が毎回並べ直されてがたつくので、透明なウインドウの上で絵だけを動かす
import AppKit

@MainActor
enum Zoom {
    private static let duration = 0.42
    private static let titleBar = NSColor(red: 0.14, green: 0.14, blue: 0.16, alpha: 1)

    /// 絵を from から to へ動かす。着いたら arrived を呼び（本物のウインドウを出す・Claude くんを出す）、絵を消してから done を呼ぶ
    static func run(from: NSRect, to: NSRect, picture: NSImage, arrived: @escaping () -> Void, done: @escaping () -> Void) {
        if NSWorkspace.shared.accessibilityDisplayShouldReduceMotion {
            arrived()
            return done()
        }
        let opening = to.width > from.width
        let stage = from.union(to).insetBy(dx: -40, dy: -40)
        let window = NSWindow(contentRect: stage, styleMask: .borderless, backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.isOpaque = false
        window.backgroundColor = .clear
        window.hasShadow = false
        window.ignoresMouseEvents = true
        window.animationBehavior = .none
        window.level = NSWindow.Level(rawValue: NSWindow.Level.floating.rawValue + 1)
        window.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        let root = NSView(frame: NSRect(origin: .zero, size: stage.size))
        root.wantsLayer = true
        window.contentView = root

        let layer = CALayer()
        let scale = window.backingScaleFactor
        layer.contents = picture.layerContents(forContentsScale: scale)
        layer.contentsScale = scale
        layer.contentsGravity = .resize
        layer.masksToBounds = true
        root.layer?.addSublayer(layer)
        let start = from.offsetBy(dx: -stage.minX, dy: -stage.minY)
        let end = to.offsetBy(dx: -stage.minX, dy: -stage.minY)
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        layer.frame = start
        layer.cornerRadius = 12
        CATransaction.commit()
        window.orderFrontRegardless()

        CATransaction.begin()
        CATransaction.setDisableActions(true)
        CATransaction.setCompletionBlock {
            MainActor.assumeIsolated {
                arrived()
                NSAnimationContext.runAnimationGroup { c in
                    c.duration = opening ? 0.2 : 0.1
                    window.animator().alphaValue = 0
                } completionHandler: {
                    MainActor.assumeIsolated {
                        window.orderOut(nil)
                        done()
                    }
                }
            }
        }
        // 足したばかりのレイヤーは frame を変えるだけでは動かず、一瞬で終わるので、始めと終わりを決めた動きを付ける
        let grow = CABasicAnimation(keyPath: "bounds.size")
        grow.fromValue = start.size
        grow.toValue = end.size
        let move = CABasicAnimation(keyPath: "position")
        move.fromValue = NSPoint(x: start.midX, y: start.midY)
        move.toValue = NSPoint(x: end.midX, y: end.midY)
        let zoom = CAAnimationGroup()
        zoom.animations = [grow, move]
        zoom.duration = duration
        // 開くときは少し行き過ぎてから収まる。閉じるときは吸い込まれるように速くなる
        zoom.timingFunction = opening
            ? CAMediaTimingFunction(controlPoints: 0.2, 0.9, 0.3, 1.04) : CAMediaTimingFunction(controlPoints: 0.5, 0, 0.8, 0.4)
        layer.frame = end
        layer.add(zoom, forKey: "zoom")
        CATransaction.commit()
    }

    /// ウインドウの絵：題の帯の下に、画面の写し（まだ無ければ 🏢）
    static func picture(size: NSSize, titleBarHeight: CGFloat, background: NSColor, page: NSImage?) -> NSImage {
        NSImage(size: size, flipped: false) { rect in
            background.setFill()
            rect.fill()
            let body = NSRect(x: 0, y: 0, width: rect.width, height: rect.height - titleBarHeight)
            if let page {
                page.draw(in: body)
            } else {
                let mark = NSAttributedString(string: "🏢", attributes: [.font: NSFont.systemFont(ofSize: min(body.width, body.height) * 0.3)])
                let s = mark.size()
                mark.draw(at: NSPoint(x: body.midX - s.width / 2, y: body.midY - s.height / 2))
            }
            titleBar.setFill()
            NSRect(x: 0, y: body.maxY, width: rect.width, height: titleBarHeight).fill()
            return true
        }
    }
}
