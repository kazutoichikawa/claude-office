// どのアプリを使っていても効くショートカット（オフィスを開く・閉じる、一覧で選ぶ・タブを開く・タスクを追加するキー）。
// キーは画面の設定ページで変える（src/app/shortcuts.ts）。画面を読み込む前から効くよう、受け取ったものを覚えておく
// Carbon の仕組みを使うと、キー入力を監視する許可（アクセシビリティ）が要らない
import AppKit
import Carbon.HIToolbox

/// ショートカットキー1つ。項目は src/domain/shortcuts.ts の Shortcut と同じ
struct Shortcut: Codable {
    var key: String
    /// キーの位置（KeyboardEvent.code）。無ければ key の文字で探す
    var code: String?
    var ctrl = false
    var alt = false
    var shift = false
    var meta = false

    /// はじめのキー（src/domain/shortcuts.ts の DEFAULT_SHORTCUTS）
    static let defaults: [String: Shortcut] = [
        "office": Shortcut(key: "スペース", code: "Space", alt: true),
        "next": Shortcut(key: "]", ctrl: true),
        "prev": Shortcut(key: "[", ctrl: true),
        "sessions": Shortcut(key: "1", code: "Digit1", ctrl: true),
        "tasks": Shortcut(key: "2", code: "Digit2", ctrl: true),
        "newTask": Shortcut(key: ";", code: "Semicolon", ctrl: true),
    ]

    @MainActor var keyCode: Int? { code.map { Self.keyCodes[$0] } ?? HotKey.keyCode(for: key) }
    var carbonModifiers: Int {
        (ctrl ? controlKey : 0) | (alt ? optionKey : 0) | (shift ? shiftKey : 0) | (meta ? cmdKey : 0)
    }
    /// 押したままにしているか（shift は押し直しても続ける）
    var isHeld: Bool {
        let now = CGEventSource.flagsState(.combinedSessionState)
        return (!ctrl || now.contains(.maskControl)) && (!alt || now.contains(.maskAlternate)) && (!meta || now.contains(.maskCommand))
    }
    /// メニューに出す文字と修飾キー。1文字で書けないキーは出さない
    var menuKey: String { code == "Space" ? " " : key.count == 1 ? key.lowercased() : "" }
    var menuModifiers: NSEvent.ModifierFlags {
        var flags: NSEvent.ModifierFlags = []
        if ctrl { flags.insert(.control) }
        if alt { flags.insert(.option) }
        if shift { flags.insert(.shift) }
        if meta { flags.insert(.command) }
        return flags
    }

    private static let keyCodes: [String: Int] = {
        var codes: [String: Int] = [
            "Space": kVK_Space, "Enter": kVK_Return, "Tab": kVK_Tab, "Backspace": kVK_Delete, "Delete": kVK_ForwardDelete,
            "ArrowUp": kVK_UpArrow, "ArrowDown": kVK_DownArrow, "ArrowLeft": kVK_LeftArrow, "ArrowRight": kVK_RightArrow,
            "Home": kVK_Home, "End": kVK_End, "PageUp": kVK_PageUp, "PageDown": kVK_PageDown,
            "Minus": kVK_ANSI_Minus, "Equal": kVK_ANSI_Equal, "BracketLeft": kVK_ANSI_LeftBracket, "BracketRight": kVK_ANSI_RightBracket,
            "Backslash": kVK_ANSI_Backslash, "Semicolon": kVK_ANSI_Semicolon, "Quote": kVK_ANSI_Quote, "Backquote": kVK_ANSI_Grave,
            "Comma": kVK_ANSI_Comma, "Period": kVK_ANSI_Period, "Slash": kVK_ANSI_Slash, "IntlYen": kVK_JIS_Yen, "IntlRo": kVK_JIS_Underscore,
        ]
        let letters = [
            kVK_ANSI_A, kVK_ANSI_B, kVK_ANSI_C, kVK_ANSI_D, kVK_ANSI_E, kVK_ANSI_F, kVK_ANSI_G, kVK_ANSI_H, kVK_ANSI_I,
            kVK_ANSI_J, kVK_ANSI_K, kVK_ANSI_L, kVK_ANSI_M, kVK_ANSI_N, kVK_ANSI_O, kVK_ANSI_P, kVK_ANSI_Q, kVK_ANSI_R,
            kVK_ANSI_S, kVK_ANSI_T, kVK_ANSI_U, kVK_ANSI_V, kVK_ANSI_W, kVK_ANSI_X, kVK_ANSI_Y, kVK_ANSI_Z,
        ]
        for (letter, code) in zip("ABCDEFGHIJKLMNOPQRSTUVWXYZ", letters) { codes["Key\(letter)"] = code }
        let digits = [
            kVK_ANSI_0, kVK_ANSI_1, kVK_ANSI_2, kVK_ANSI_3, kVK_ANSI_4, kVK_ANSI_5, kVK_ANSI_6, kVK_ANSI_7, kVK_ANSI_8, kVK_ANSI_9,
        ]
        for (n, code) in digits.enumerated() { codes["Digit\(n)"] = code }
        let pad = [
            kVK_ANSI_Keypad0, kVK_ANSI_Keypad1, kVK_ANSI_Keypad2, kVK_ANSI_Keypad3, kVK_ANSI_Keypad4,
            kVK_ANSI_Keypad5, kVK_ANSI_Keypad6, kVK_ANSI_Keypad7, kVK_ANSI_Keypad8, kVK_ANSI_Keypad9,
        ]
        for (n, code) in pad.enumerated() { codes["Numpad\(n)"] = code }
        let functions = [
            kVK_F1, kVK_F2, kVK_F3, kVK_F4, kVK_F5, kVK_F6, kVK_F7, kVK_F8, kVK_F9, kVK_F10,
            kVK_F11, kVK_F12, kVK_F13, kVK_F14, kVK_F15, kVK_F16, kVK_F17, kVK_F18, kVK_F19, kVK_F20,
        ]
        for (n, code) in functions.enumerated() { codes["F\(n + 1)"] = code }
        return codes
    }()
}

@MainActor
enum HotKey {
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

    /// ほかのアプリか macOS が使っているか。独占されたキーは、register は成功しても、押したときに届かない。
    /// 自分で登録しているあいだに調べると、いつも使っていることになる
    static func isTaken(_ shortcut: Shortcut) -> Bool {
        guard let key = shortcut.keyCode else { return true }
        var ref: EventHotKeyRef?
        let status = RegisterEventHotKey(
            UInt32(key), UInt32(shortcut.carbonModifiers), EventHotKeyID(signature: 0x434F_4646, id: 0),
            GetApplicationEventTarget(), OptionBits(kEventHotKeyExclusive), &ref)
        if let ref { UnregisterEventHotKey(ref) }
        return status != noErr
    }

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

/// ショートカットキーの設定と登録。オフィスを開く・閉じるキーはいつも、一覧で選ぶ・タブを開く・タスクを追加するキーは、Claude くんが歩いているあいだと、オフィスが開いていてほかのアプリを使っているあいだに受ける。
/// オフィスを使っているあいだは、画面がキーをじかに受けるので登録しない（押し続けたときの繰り返しも、そのまま効く）
@MainActor
final class ShortcutKeys {
    private static let savedKey = "shortcuts"
    private let onOffice: () -> Void
    private let onPress: (String) -> Void
    private let onRelease: (String) -> Void
    private(set) var shortcuts: [String: Shortcut]
    private var refs: [EventHotKeyRef] = []
    private var waiting: Task<Void, Never>?
    private var outside = false
    /// 設定ページで、新しいキーを押してもらっているあいだ
    private var paused = false

    init(onOffice: @escaping () -> Void, onPress: @escaping (String) -> Void, onRelease: @escaping (String) -> Void) {
        self.onOffice = onOffice
        self.onPress = onPress
        self.onRelease = onRelease
        let saved = UserDefaults.standard.data(forKey: Self.savedKey).flatMap { try? JSONDecoder().decode([String: Shortcut].self, from: $0) }
        shortcuts = Shortcut.defaults.merging(saved ?? [:]) { $1 }
        register()
    }

    /// Claude くんが歩いているか、オフィスが開いていてほかのアプリを使っているか。呼ぶたびに登録し直す（つないでいるキーボードや配列が変わっていることがある）
    func set(outside: Bool) {
        self.outside = outside
        register()
    }

    /// 設定ページで変えたキーにする。返すのは、ほかのアプリか macOS が使っているもの
    func change(_ next: [String: Shortcut]) -> [String] {
        shortcuts = Shortcut.defaults.merging(next.filter { Shortcut.defaults[$0.key] != nil }) { $1 }
        if let data = try? JSONEncoder().encode(shortcuts) { UserDefaults.standard.set(data, forKey: Self.savedKey) }
        unregister()
        let taken = shortcuts.filter { HotKey.isTaken($0.value) }.map(\.key)
        paused = false
        register()
        return taken
    }

    func pause() {
        paused = true
        unregister()
    }

    private func unregister() {
        refs.forEach(HotKey.unregister)
        refs = []
    }

    private func register() {
        unregister()
        guard !paused else { return }
        for (i, action) in ["office", "next", "prev", "sessions", "tasks", "newTask"].enumerated() where action == "office" || outside {
            guard let shortcut = shortcuts[action], let key = shortcut.keyCode else { continue }
            let ref = HotKey.register(id: UInt32(i + 1), key: key, modifiers: shortcut.carbonModifiers) { [weak self] in
                if action == "office" { self?.onOffice() } else { self?.pressed(action, shortcut) }
            }
            if let ref { refs.append(ref) }
        }
    }

    private func pressed(_ action: String, _ shortcut: Shortcut) {
        onPress(action)
        guard action == "next" || action == "prev", waiting == nil else { return }
        // オフィスが手前に出るより先にキーを離すと、離したことが画面に届かないので、こちらでも見る
        waiting = Task { [weak self] in
            while shortcut.isHeld { try? await Task.sleep(for: .milliseconds(15)) }
            self?.waiting = nil
            self?.onRelease(action)
        }
    }
}
