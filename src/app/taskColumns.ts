/** タスクの一覧の左の欄（エピック・タスク）の幅。ドラッグで決めた幅を、このブラウザ・アプリに覚えておく */
export interface Columns { epic: number; task: number }
export type Column = keyof Columns;

export const COLUMNS: Columns = { epic: 156, task: 280 };
/** タスクは、サブタスクの行のボタンがはみ出さない幅 */
export const COLUMN_MIN: Columns = { epic: 90, task: 224 };
/** 右端の境目をいつでもつかめるように、タイムラインを少しは残す */
const REST = 24;

/** 枠の幅（room。まだ測れていなければ 0）に収める。足りなければタスク、エピックの順に縮める。エピックの欄が無いときは 0 */
export function fitColumns(want: Columns, room: number, hasEpic: boolean): Columns {
  const all = room ? room - REST : Number.POSITIVE_INFINITY;
  const epic = hasEpic ? Math.max(COLUMN_MIN.epic, Math.min(want.epic, all - COLUMN_MIN.task)) : 0;
  return { epic, task: Math.max(COLUMN_MIN.task, Math.min(want.task, all - epic)) };
}

const KEY = 'claude-company:task-columns';

export function loadColumns(): Columns {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Columns> | null;
    const width = (c: Column) => (typeof v?.[c] === 'number' && v[c] >= COLUMN_MIN[c] ? v[c] : COLUMNS[c]);
    return { epic: width('epic'), task: width('task') };
  } catch {
    return COLUMNS; // 保存が使えない環境では、開くたびにはじめの幅
  }
}

export function saveColumns(v: Columns): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(v));
  } catch {
    // 覚えられなくても、幅は変わったままにする
  }
}
