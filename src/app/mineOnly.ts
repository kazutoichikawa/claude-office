/** タスクの一覧を「自分のタスクのみ」にしているか。このブラウザ・アプリに覚えておく */
const KEY = 'claude-company:task-mine-only';

export function loadMineOnly(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false; // 保存が使えない環境では、開くたびに全員分
  }
}

export function saveMineOnly(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    // 覚えられなくても、いまの表示は変わったままにする
  }
}
