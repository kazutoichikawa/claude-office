import '@/style.css';
import { createRoot } from 'react-dom/client';
import { loadData } from '@/services/dataSource';
import { AppProvider } from '@/app/AppContext';
import { applyTextSize } from '@/app/textSize';
import { App } from '@/components/App';

// StrictMode は使わない（開発時に effect が2回走り、Phaser・SSE・トーストが二重になる）
async function main(): Promise<void> {
  applyTextSize();
  // API（= DB）から読み込む。繋がらなければモックデータ（fallback）。モックの知らせは AppProvider がトーストで出す
  const { departments, sessions, scenarios, products, shelfItems, source, fallback } = await loadData();
  const root = document.getElementById('root');
  if (!root) throw new Error('#root の要素がありません（index.html を確認してください）');
  createRoot(root).render(
    <AppProvider data={{ departments, sessions, products, shelfItems }} source={source} fallback={fallback}>
      <App scenarios={scenarios} />
    </AppProvider>,
  );
}

void main();
