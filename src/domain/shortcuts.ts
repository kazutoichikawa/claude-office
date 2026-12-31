/** ショートカットキーの決まり（見分け方・表示・変えるときの確認）。保存は src/app/shortcuts.ts、アプリ側は mac/hotkey.swift */

/** キーの押し方（KeyboardEvent の使う項目だけ） */
export interface KeyPress {
  key: string;
  /** キーの位置 */
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/** office=オフィスを開く・閉じる（Mac アプリだけ）、next / prev=一覧で下・上へ選ぶ、sessions / tasks=タブを開く、newTask=タスクを追加する画面を開く */
export const SHORTCUT_ACTIONS = ['office', 'next', 'prev', 'sessions', 'tasks', 'newTask'] as const;
export type ShortcutAction = (typeof SHORTCUT_ACTIONS)[number];

export interface Shortcut {
  /** 表示する名前（文字のキーはその文字） */
  key: string;
  /** キーの位置。null なら key の文字で見分ける（配列（US / JIS）で場所の違う ] [ のため） */
  code: string | null;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
}
export type Shortcuts = Record<ShortcutAction, Shortcut>;

const NO_MODS = { ctrl: false, alt: false, shift: false, meta: false };
export const DEFAULT_SHORTCUTS: Shortcuts = {
  office: { ...NO_MODS, key: 'スペース', code: 'Space', alt: true },
  next: { ...NO_MODS, key: ']', code: null, ctrl: true },
  prev: { ...NO_MODS, key: '[', code: null, ctrl: true },
  sessions: { ...NO_MODS, key: '1', code: 'Digit1', ctrl: true },
  tasks: { ...NO_MODS, key: '2', code: 'Digit2', ctrl: true },
  newTask: { ...NO_MODS, key: ';', code: 'Semicolon', ctrl: true },
};

export const SHORTCUT_LABEL: Record<ShortcutAction, string> = {
  office: 'オフィスを開く・閉じる',
  next: '一覧で下を選ぶ',
  prev: '一覧で上を選ぶ',
  sessions: '「オフィス」のタブを開く',
  tasks: '「タスク」のタブを開く',
  newTask: 'タスクを追加する',
};

/** 押したまま選び、離すと開くもの */
const HELD: readonly ShortcutAction[] = ['next', 'prev'];

/** control を押していると、文字の代わりに届くことがある制御文字。[ の U+001B は Esc と同じなので入れない */
const CONTROL_CHARS: Record<string, string> = { '\u001c': '\\', '\u001d': ']', '\u001e': '^', '\u001f': '_' };

const NAMED: Record<string, string> = {
  Space: 'スペース', Enter: 'return', Tab: 'tab', Backspace: 'delete', Delete: 'forward delete',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Home: 'home', End: 'end', PageUp: 'page up', PageDown: 'page down',
};
/** 文字が読めないとき（option を押しているなど）の表示。US 配列の文字 */
const SYMBOLS: Record<string, string> = {
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Backquote: '`', Comma: ',', Period: '.', Slash: '/', IntlYen: '¥', IntlRo: '_',
};
const isFunctionKey = (code: string | null) => /^F([1-9]|1\d|20)$/.test(code ?? '');

const sameMods = (s: Shortcut, e: KeyPress) => s.ctrl === e.ctrlKey && s.alt === e.altKey && s.shift === e.shiftKey && s.meta === e.metaKey;

export function matches(s: Shortcut, e: KeyPress): boolean {
  if (!sameMods(s, e)) return false;
  if (s.code === null) return e.key === s.key || CONTROL_CHARS[e.key] === s.key;
  // 位置が届かないときは、文字で見る
  return e.code ? e.code === s.code : e.key === s.key;
}

/** 押したまま選ぶキーを離したか。shift は押し直しても続ける */
export const released = (s: Shortcut, e: KeyPress): boolean => (s.ctrl && !e.ctrlKey) || (s.alt && !e.altKey) || (s.meta && !e.metaKey);

/** 押したキーをショートカットにする。修飾キーだけのとき・使えないキーなら null */
export function toShortcut(e: KeyPress): Shortcut | null {
  const code = e.code ?? '';
  let key = NAMED[code] ?? /^(?:Key|Digit)(.)$/.exec(code)?.[1] ?? (isFunctionKey(code) ? code : undefined);
  const pad = /^Numpad(\d)$/.exec(code);
  if (pad) key = `テンキー ${pad[1]}`;
  if (!key && code in SYMBOLS) {
    const typed = CONTROL_CHARS[e.key] ?? e.key;
    key = !e.altKey && /^[!-~¥]$/.test(typed) ? typed : SYMBOLS[code];
  }
  return key ? { key, code, ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey, meta: e.metaKey } : null;
}

export const modNames = (s: Shortcut): string[] => [s.ctrl && 'control', s.alt && 'option', s.shift && 'shift', s.meta && 'command'].filter((m) => m !== false);
export const shortcutText = (s: Shortcut): string => [...modNames(s), s.key].join(' + ');
export const sameShortcut = (a: Shortcut, b: Shortcut): boolean => shortcutText(a) === shortcutText(b);

/** アプリのメニューと、文字の編集で使う ⌘ のキー（mac/main.swift の makeMenu） */
const MENU_KEYS = 'ACHMQRTVWXZ0';

/** 使えないわけ。使えるなら null */
export function shortcutError(action: ShortcutAction, s: Shortcut, all: Shortcuts): string | null {
  const held = s.ctrl || s.alt || s.meta;
  if (HELD.includes(action) && !held) return 'control・option・command のどれかと一緒に押してください（離したときに開くため）';
  if (!held && !isFunctionKey(s.code)) return 'control・option・command のどれかと一緒に押してください';
  if (s.meta && !s.ctrl && !s.alt && MENU_KEYS.includes(s.key)) return `${shortcutText(s)} は、アプリのメニューで使っています`;
  const other = SHORTCUT_ACTIONS.find((a) => a !== action && sameShortcut(all[a], s));
  return other ? `${shortcutText(s)} は、ほかの操作（${SHORTCUT_LABEL[other]}）で使っています` : null;
}

/** 保存してあった設定を読む。壊れているものは、はじめのキーに戻す */
export function readShortcuts(raw: unknown): Shortcuts {
  const saved = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const result = { ...DEFAULT_SHORTCUTS };
  for (const action of SHORTCUT_ACTIONS) {
    const s = saved[action] as Partial<Shortcut> | null | undefined;
    if (!s || typeof s !== 'object' || typeof s.key !== 'string' || !s.key || typeof s.code !== 'string') continue;
    result[action] = { key: s.key, code: s.code, ctrl: s.ctrl === true, alt: s.alt === true, shift: s.shift === true, meta: s.meta === true };
  }
  return result;
}
