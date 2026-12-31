import { useSyncExternalStore } from 'react';
import { DEFAULT_TEXT_SIZE, readTextSize, textScale, type TextSize } from '@/domain/textSize';

/** 文字の大きさの設定。このブラウザ・アプリに覚えておき、画面には CSS の --t（倍率）で渡す */
const KEY = 'claude-company:text-size';

function load(): TextSize {
  try {
    return readTextSize(localStorage.getItem(KEY));
  } catch {
    return DEFAULT_TEXT_SIZE;
  }
}

let size = load();
const listeners = new Set<() => void>();

/** いまの大きさを画面に効かせる（最初の描画の前に呼ぶ） */
export const applyTextSize = (): void => document.documentElement.style.setProperty('--t', String(textScale(size)));

export const useTextSize = (): TextSize =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => size,
  );

export function saveTextSize(next: TextSize): void {
  size = next;
  try {
    if (next === DEFAULT_TEXT_SIZE) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, next);
  } catch {
    // 覚えられなくても、開いているあいだは変わったままにする
  }
  applyTextSize();
  for (const l of listeners) l();
}
