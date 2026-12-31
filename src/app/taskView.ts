/**
 * タスクの一覧の見た目。「オフィス」のタブに替えると一覧は消えるので、ここに覚えておき、戻ったら同じところを見せる。
 * 週・月は、このブラウザ・アプリにも覚えておく。見ていたところは、開いているあいだだけ
 */
export type TaskScale = 'week' | 'month';

const KEY = 'claude-company:task-scale';

export const readTaskScale = (v: unknown): TaskScale => (v === 'month' ? 'month' : 'week');

export function loadTaskScale(): TaskScale {
  try {
    return readTaskScale(localStorage.getItem(KEY));
  } catch {
    return 'week';
  }
}

export function saveTaskScale(v: TaskScale): void {
  try {
    localStorage.setItem(KEY, v);
  } catch {
    // 覚えられなくても、見た目は変わったままにする
  }
}

/** 見ていたところ。left=左端の日、top=縦の位置（px）、today=見ていた日 */
export interface TaskPlace { left: number; top: number; today: number }

let place: TaskPlace | null = null;

/** 前に見ていたところ。はじめてか、日付が変わっていれば、今日の前の日から見せる */
export const taskPlace = (today: number): TaskPlace => (place?.today === today ? place : { left: today - 1, top: place?.top ?? 0, today });
export const keepTaskPlace = (v: TaskPlace): void => {
  place = v;
};
