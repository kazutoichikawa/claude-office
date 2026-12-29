// どのアプリを使っていても効くショートカット（⌃⌥C）。
// Carbon の仕組みを使うと、キー入力を監視する許可（アクセシビリティ）が要らない
import AppKit
import Carbon.HIToolbox

@MainActor
enum HotKey {
    /// メニューに出す表記。変えるときは下の register のキーも合わせる
    static let menuKey = "c"
    static let menuModifiers: NSEvent.ModifierFlags = [.control, .option]

    private static var action: () -> Void = {}
    private static var ref: EventHotKeyRef?

    static func register(_ action: @escaping () -> Void) {
        self.action = action
        var pressed = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        InstallEventHandler(GetApplicationEventTarget(), { _, _, _ in
            MainActor.assumeIsolated { HotKey.action() }
            return noErr
        }, 1, &pressed, nil, nil)
        let id = EventHotKeyID(signature: 0x434F_4646, id: 1) // 'COFF'
        let status = RegisterEventHotKey(
            UInt32(kVK_ANSI_C), UInt32(controlKey | optionKey), id, GetApplicationEventTarget(), 0, &ref)
        if status != noErr { NSLog("ショートカットを登録できませんでした: \(status)") }
    }
}
