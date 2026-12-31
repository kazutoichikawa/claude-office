/** オフィスとタスクの一覧の文字の大きさ。scale は、はじめの大きさに対する倍率（style.css の --t） */
export const TEXT_SIZES = [
  { id: 'small', label: '小', scale: 0.9 },
  { id: 'normal', label: '標準', scale: 1 },
  { id: 'large', label: '大', scale: 1.15 },
  { id: 'xlarge', label: '特大', scale: 1.3 },
] as const;

export type TextSize = (typeof TEXT_SIZES)[number]['id'];
export const DEFAULT_TEXT_SIZE: TextSize = 'normal';

/** 覚えておいた値を読む。知らない値なら、はじめの大きさ */
export const readTextSize = (v: unknown): TextSize => TEXT_SIZES.find((s) => s.id === v)?.id ?? DEFAULT_TEXT_SIZE;
export const textScale = (size: TextSize): number => TEXT_SIZES.find((s) => s.id === size)?.scale ?? 1;
