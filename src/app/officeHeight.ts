/** ドラッグで決めたオフィスの高さ（px）を、このブラウザ・アプリに覚えておく。null は「決めていない＝自動」 */
const KEY = 'claude-company:office-height';

export function loadOfficeHeight(): number | null {
  try {
    const v = Number(localStorage.getItem(KEY));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null; // 保存が使えない環境では、開くたびに自動
  }
}

export function saveOfficeHeight(px: number | null): void {
  try {
    if (px === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, String(px));
  } catch {
    // 覚えられなくても、高さは変わったままにする
  }
}
