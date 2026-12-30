// どのアプリを使っていても効くショートカット（option + スペースと、オフィスが開いているあいだの control + ] / [ / 1 / 2）。
// Carbon の仕組みを使うと、キー入力を監視する許可（アクセシビリティ）が要らない
import AppKit
import Carbon.HIToolbox

@MainActor
enum HotKey {
    /// オフィスを開く・閉じるキー：option + スペース。変えるときは、登録する値とメニューに出す表記をそろえる
    static let officeKey = kVK_Space
    static let officeModifiers = optionKey
    static let menuKey = " "
    static let menuModifiers: NSEvent.ModifierFlags = [.option]

    private static var actions: [UInt32: () -> Void] = [:]
    private static var installed = false

    /// 返り値を unregister に渡すとやめる。ほかのアプリが先に取っていて登録できなければ nil
    static func register(id: UInt32, key: Int, modifiers: Int, _ action: @escaping () -> Void) -> EventHotKeyRef? {
        install()
        var ref: EventHotKeyRef?
        let status = RegisterEventHotKey(
            UInt32(key), UInt32(modifiers), EventHotKeyID(signature: 0x434F_4646, id: id), // 'COFF'
            GetApplicationEventTarget(), 0, &ref)
        guard status == noErr else {
            NSLog("ショートカットを登録できませんでした（\(id)）: \(status)")
            return nil
        }
        actions[id] = action
        return ref
    }

    static func unregister(_ ref: EventHotKeyRef) { UnregisterEventHotKey(ref) }

    private static func install() {
        guard !installed else { return }
        installed = true
        var pressed = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        InstallEventHandler(GetApplicationEventTarget(), { _, event, _ in
            var id = EventHotKeyID()
            let status = GetEventParameter(
                event, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID), nil,
                MemoryLayout<EventHotKeyID>.size, nil, &id)
            guard status == noErr else { return status }
            MainActor.assumeIsolated { HotKey.actions[id.id]?() }
            return noErr
        }, 1, &pressed, nil, nil)
    }

    /// その文字を打つキーの番号。配列（US / JIS）で [ ] の場所が違うので、いまの配列から探す
    static func keyCode(for character: String) -> Int? {
        guard let source = TISCopyCurrentASCIICapableKeyboardLayoutInputSource()?.takeRetainedValue(),
              let raw = TISGetInputSourceProperty(source, kTISPropertyUnicodeKeyLayoutData) else { return nil }
        let data = Unmanaged<CFData>.fromOpaque(raw).takeUnretainedValue() as Data
        return data.withUnsafeBytes { buffer -> Int? in
            guard let layout = buffer.bindMemory(to: UCKeyboardLayout.self).baseAddress else { return nil }
            return (0..<128).first { code in
                var dead: UInt32 = 0
                var length = 0
                var chars = [UniChar](repeating: 0, count: 4)
                let status = UCKeyTranslate(
                    layout, UInt16(code), UInt16(kUCKeyActionDown), 0, UInt32(LMGetKbdType()),
                    OptionBits(kUCKeyTranslateNoDeadKeysMask), &dead, chars.count, &length, &chars)
                return status == noErr && String(utf16CodeUnits: chars, count: length) == character
            }
        }
    }
}

/// オフィスが開いているあいだ、ほかのアプリを使っていても control + ] / [（セッションを選ぶ）と control + 1 / 2（タブの切り替え）をオフィスで受ける。
/// オフィスを使っているあいだは、画面がキーをじかに受けるので登録しない（押し続けたときの繰り返しも、そのまま効く）
@MainActor
final class SwitchKeys {
    private let onStep: (String) -> Void
    private let onRelease: () -> Void
    private var refs: [EventHotKeyRef] = []
    private var waiting: Task<Void, Never>?

    init(onStep: @escaping (String) -> Void, onRelease: @escaping () -> Void) {
        self.onStep = onStep
        self.onRelease = onRelease
    }

    /// 呼ぶたびに登録し直す（つないでいるキーボードや配列が変わっていることがある）
    func set(_ on: Bool) {
        refs.forEach(HotKey.unregister)
        refs = []
        guard on else { return }
        for (id, character) in [(UInt32(2), "]"), (UInt32(3), "["), (UInt32(4), "1"), (UInt32(5), "2")] {
            guard let key = HotKey.keyCode(for: character) else { continue }
            if let ref = HotKey.register(id: id, key: key, modifiers: controlKey, { [weak self] in self?.pressed(character) }) {
                refs.append(ref)
            }
        }
    }

    private func pressed(_ character: String) {
        onStep(character)
        guard waiting == nil else { return }
        // オフィスが手前に出るより先に control を離すと、離したことが画面に届かないので、こちらでも見る
        waiting = Task { [weak self] in
            while CGEventSource.flagsState(.combinedSessionState).contains(.maskControl) {
                try? await Task.sleep(for: .milliseconds(15))
            }
            self?.waiting = nil
            self?.onRelease()
        }
    }
}
