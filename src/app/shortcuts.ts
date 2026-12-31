import { useSyncExternalStore } from 'react';
import { DEFAULT_SHORTCUTS, matches, readShortcuts, sameShortcut, SHORTCUT_ACTIONS, type Shortcut, type ShortcutAction, type Shortcuts } from '@/domain/shortcuts';

/**
 * ショートカットキーの設定。このブラウザ・アプリに覚えておき、Mac アプリには開いたときと変えたときに渡す
 * （ほかのアプリを使っているときのキーは、アプリが登録する。mac/hotkey.swift）
 */
const KEY = 'claude-company:shortcuts';

interface ShortcutState {
  keys: Shortcuts;
  /** ほかのアプリか macOS が使っていて、ほかのアプリからは効かないもの（Mac アプリが調べる） */
  taken: ShortcutAction[];
}

type Shell = { postMessage(message: { keys: Shortcuts } | { paused: true }): Promise<{ taken: ShortcutAction[] }> };
const handlers = () => (window as { webkit?: { messageHandlers?: { shortcuts?: Shell; openBehind?: unknown } } }).webkit?.messageHandlers;
/** browser=ブラウザ、old=ショートカットの設定を受け取れない、古い Mac アプリ */
export const shellKind = (): 'app' | 'old' | 'browser' => (handlers()?.shortcuts ? 'app' : handlers()?.openBehind ? 'old' : 'browser');

function load(): Shortcuts {
  try {
    return readShortcuts(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return DEFAULT_SHORTCUTS;
  }
}

let state: ShortcutState = { keys: load(), taken: [] };
const listeners = new Set<() => void>();
const publish = (next: ShortcutState) => {
  state = next;
  for (const l of listeners) l();
};

export const useShortcuts = (): ShortcutState =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );

/** Mac アプリに渡し、ほかで使われているキーを教えてもらう。止めていたキーも、これで動き出す */
export async function sendShortcuts(): Promise<void> {
  const { keys } = state;
  const reply = await handlers()?.shortcuts?.postMessage({ keys }).catch(() => null);
  if (reply && state.keys === keys) publish({ keys, taken: reply.taken });
}

/** 新しいキーを押してもらうあいだ、アプリのキーを止める（いまのキーを押しても、オフィスが閉じないように） */
export const pauseShortcuts = (): void => void handlers()?.shortcuts?.postMessage({ paused: true }).catch(() => null);

export function saveShortcuts(change: Partial<Shortcuts>): void {
  const keys = { ...state.keys, ...change };
  // はじめのキーに戻したものは、覚えない
  const changed = SHORTCUT_ACTIONS.filter((a) => !sameShortcut(keys[a], DEFAULT_SHORTCUTS[a]));
  for (const a of SHORTCUT_ACTIONS) if (!changed.includes(a)) keys[a] = DEFAULT_SHORTCUTS[a];
  try {
    if (changed.length) localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(changed.map((a) => [a, keys[a]]))));
    else localStorage.removeItem(KEY);
  } catch {
    // 覚えられなくても、開いているあいだは変わったままにする
  }
  publish({ keys, taken: [] });
  void sendShortcuts();
}

/** ほかのアプリを使っているあいだに押されたキーは、Mac アプリがこのイベントで知らせる（mac/main.swift の sendShortcut） */
type OutsideEvent = CustomEvent<{ action: ShortcutAction; phase: 'press' | 'release' }>;

/** actions のどれかが押されたら run を呼ぶ。e が null なら、ほかのアプリを使っているあいだに押された */
export function listenShortcuts(actions: readonly ShortcutAction[], run: (action: ShortcutAction, e: KeyboardEvent | null, shortcut: Shortcut) => void, release?: () => void): () => void {
  const onKeyDown = (e: KeyboardEvent) => {
    const action = actions.find((a) => matches(state.keys[a], e));
    if (action) run(action, e, state.keys[action]);
  };
  const onOutside = (ev: Event) => {
    const { action, phase } = (ev as OutsideEvent).detail;
    if (!actions.includes(action)) return;
    if (phase === 'release') release?.();
    else run(action, null, state.keys[action]);
  };
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('office-shortcut', onOutside);
  return () => {
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('office-shortcut', onOutside);
  };
}
