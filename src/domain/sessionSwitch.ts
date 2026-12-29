/** キーの押し方（KeyboardEvent の使う項目だけ） */
export interface KeyPress {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/**
 * 連携セッションを選ぶキー：control + ] → 1（下へ）、control + shift + ] → -1（上へ）、それ以外は null。
 * 配列（US / JIS）で ] の場所が違うので、キーの位置（code）ではなく文字で見分ける。
 * control を押していると、] の代わりに制御文字（U+001D）が届くことがある。shift 付きでは } になる
 */
export function switchStep(e: KeyPress): 1 | -1 | null {
  if (!e.ctrlKey || e.metaKey || e.altKey) return null;
  if (e.key !== ']' && e.key !== '}' && e.key !== '\u001d') return null;
  return e.shiftKey ? -1 : 1;
}

/** 次に選ぶ ID。何も選んでいなければ、下へは先頭・上へは最後。端まで行ったら反対の端に回る。一覧が空なら null */
export function nextSelection(ids: string[], current: string | null, step: 1 | -1): string | null {
  if (ids.length === 0) return null;
  const i = current === null ? -1 : ids.indexOf(current);
  if (i < 0) return step === 1 ? ids[0] : ids[ids.length - 1];
  return ids[(i + step + ids.length) % ids.length];
}
