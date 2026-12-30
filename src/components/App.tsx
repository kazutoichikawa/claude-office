import { useEffect } from 'react';
import type { Scenario } from '@/domain/types';
import { useApp } from '@/app/AppContext';
import { Area } from '@/components/floor/Area';
import { ListPanel } from '@/components/ListPanel';
import { SplitHandle } from '@/components/SplitHandle';
import { OfficeBar } from '@/components/OfficeBar';
import { DepartmentDialog } from '@/components/dialogs/DepartmentDialog';
import { OfficeDialog } from '@/components/dialogs/OfficeDialog';
import { ProductDialog } from '@/components/dialogs/ProductDialog';
import { FlowDialog } from '@/components/dialogs/FlowDialog';
import { TaskDialog } from '@/components/dialogs/TaskDialog';
import { TicketSettingsDialog } from '@/components/dialogs/TicketSettingsDialog';
import { Bookshelf } from '@/components/Bookshelf';

/**
 * 画面全体。上から、フロアの表示枠（Area）と人数・部署の追加の行、高さを変えるつまみ、連携セッションとタスクの枠（ListPanel）。
 * モーダル（部署／Claude のメニューなど／プロダクト／フロー／タスク）と本棚パネルは最後に置く。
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
        <Area scenarios={scenarios} />
        <OfficeBar />
        <SplitHandle />
        <ListPanel />
      </div>
      <DepartmentDialog />
      <OfficeDialog />
      <ProductDialog />
      <FlowDialog />
      <TaskDialog />
      <TicketSettingsDialog />
      <Bookshelf />
    </>
  );
}
