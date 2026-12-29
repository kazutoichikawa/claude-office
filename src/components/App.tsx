import { useEffect } from 'react';
import type { Scenario } from '../domain/types';
import { useApp } from '../app/AppContext';
import { Header } from './Header';
import { Footer } from './Footer';
import { Area } from './floor/Area';
import { SessionList } from './SessionList';
import { DepartmentCardList } from './cards/DepartmentCardList';
import { OfficeDialog } from './dialogs/OfficeDialog';
import { ProductDialog } from './dialogs/ProductDialog';
import { FlowDialog } from './dialogs/FlowDialog';
import { Bookshelf } from './Bookshelf';

/**
 * 画面全体。ヘッダー、フロアの表示枠（Area）と部署カードの一覧、フッター。
 * モーダル（部署・Claude／プロダクト／フロー）と本棚パネルは最後に置く。
 */
export function App({ scenarios }: { scenarios: Scenario[] }) {
  const { scene, state, actions } = useApp();

  // 開発時はコンソールからシーン・ストア・操作を触れるようにする（常に最新に差し替える）
  useEffect(() => {
    if (import.meta.env.DEV) Object.assign(window, { __claudeCompany: { scene, state, actions } });
  }, [scene, state, actions]);

  return (
    <>
      <div className="app">
        <Header />
        <div className="main">
          <section id="office">
            <Area scenarios={scenarios} />
            <DepartmentCardList />
          </section>
          <SessionList />
        </div>
        <Footer />
      </div>
      <OfficeDialog />
      <ProductDialog />
      <FlowDialog />
      <Bookshelf />
    </>
  );
}
