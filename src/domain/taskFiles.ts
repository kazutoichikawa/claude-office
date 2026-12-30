import type { Check } from '@/domain/rules';

/** タスクの参照資料の決まり。画面とサーバーで共通 */
export const TASK_FILE_MAX_BYTES = 20 * 1024 * 1024;
export const TASK_FILES_MAX = 10;
export const TASK_FILE_NAME_MAX = 200;

/** 受け付ける拡張子と、開くときの形式 */
const TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain; charset=utf-8',
  md: 'text/plain; charset=utf-8',
  csv: 'text/plain; charset=utf-8',
};
/** ファイル選択の accept */
export const TASK_FILE_ACCEPT = Object.keys(TYPES).map((ext) => `.${ext}`).join(',');

/** 拡張子（小文字）。受け付けないものは null */
export function taskFileExt(name: string): string | null {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase();
  return ext && Object.hasOwn(TYPES, ext) ? ext : null;
}
export const taskFileType = (name: string): string => TYPES[taskFileExt(name) ?? ''] ?? 'application/octet-stream';
/** ブラウザの中でそのまま見られるもの。ほかはダウンロードになる */
export const opensInBrowser = (name: string): boolean => /^(application\/pdf|image\/|text\/)/.test(taskFileType(name));

/** ファイル名と大きさを確かめる。名前は、制御文字とフォルダの区切りを除いて返す */
export function checkTaskFile(rawName: unknown, size: number): Check<string> {
  const name = typeof rawName === 'string' ? rawName.normalize('NFC').replace(/[\p{Cc}\p{Zl}\p{Zp}/\\]/gu, '').trim() : '';
  if (!name) return { ok: false, error: 'ファイル名を確認してください' };
  if ([...name].length > TASK_FILE_NAME_MAX) return { ok: false, error: `ファイル名は${TASK_FILE_NAME_MAX}文字以内にしてください` };
  if (!taskFileExt(name)) return { ok: false, error: '対応していない形式です（PDF・画像・Word・Excel・PowerPoint・txt・md・csv）' };
  if (size <= 0) return { ok: false, error: '中身が空のファイルです' };
  if (size > TASK_FILE_MAX_BYTES) return { ok: false, error: `1ファイル${TASK_FILE_MAX_BYTES / 1024 / 1024}MBまでです` };
  return { ok: true, value: name };
}

/** 「820KB」「1.5MB」 */
export const sizeLabel = (bytes: number): string =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))}KB` : `${(bytes / 1024 / 1024).toFixed(1)}MB`;
