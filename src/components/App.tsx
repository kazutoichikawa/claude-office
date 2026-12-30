import { useEffect, useRef, type CSSProperties } from 'react';
import type { Scenario } from '@/domain/types';
import { useApp } from '@/app/AppContext';
import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';
import { Area } from '@/components/floor/Area';
import { ResizeHandle, useStoredSize } from '@/components/ResizeHandle';
import { SessionList } from '@/components/SessionList';
import { OfficeBar } from '@/components/OfficeBar';
import { DepartmentDialog } from '@/components/dialogs/DepartmentDialog';
import { OfficeDialog } from '@/components/dialogs/OfficeDialog';
import { ProductDialog } from '@/components/dialogs/ProductDialog';
import { FlowDialog } from '@/components/dialogs/FlowDialog';
import { Bookshelf } from '@/components/Bookshelf';

/** 一覧の幅の下限と、フロアに残す幅（px）。style.css の .main と合わせる */
const LIST_MIN = 120;
const FLOOR_MIN = 240;

/**
 * 画面全体。ヘッダー、フロアの表示枠（Area）と部署の追加の行、連携セッションの一覧、フッター。
 * モーダル（部署／Claude のメニューなど／プロダクト／フロー）と本棚パネルは最後に置く。
 */
export function App({ scenarios }: { scenarios: Scenario[] }) {
  const { scene, state, actions } = useApp();

  const [listWidth, setListWidth] = useStoredSize('session-list-width');
  const mainRef = useRef<HTMLDivElement>(null);

  // 開発時はコンソールからシーン・ストア・操作を触れるようにする（常に最新に差し替える）
  useEffect(() => {
    if (import.meta.env.DEV) Object.assign(window, { __claudeCompany: { scene, state, actions } });
  }, [scene, state, actions]);

  return (
    <>
      <div className="app">
        <Header />
        <div className="main" ref={mainRef} style={listWidth ? ({ '--slw': `${listWidth}px` } as CSSProperties) : undefined}>
          <section>
            <Area scenarios={scenarios} />
            <OfficeBar />
          </section>
          <ResizeHandle
            axis="x"
            grow={-1}
            label="連携セッションの幅を変える"
            min={LIST_MIN}
            value={listWidth}
            measure={() => ({
              size: mainRef.current?.querySelector('.slist')?.getBoundingClientRect().width ?? LIST_MIN,
              max: Math.max(LIST_MIN, (mainRef.current?.clientWidth ?? 0) - FLOOR_MIN - 12),
            })}
            onResize={setListWidth}
          />
          <SessionList />
        </div>
        <Footer />
      </div>
      <DepartmentDialog />
      <OfficeDialog />
      <ProductDialog />
      <FlowDialog />
      <Bookshelf />
    </>
  );
}
