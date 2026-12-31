import { useEffect, useRef } from 'react';
import type { Scenario } from '@/domain/types';
import { useApp } from '@/app/AppContext';
import { useSettingsOpen } from '@/app/page';
import { sendShortcuts } from '@/app/shortcuts';
import { Area } from '@/components/floor/Area';
import { ListPanel } from '@/components/ListPanel';
import { SplitHandle } from '@/components/SplitHandle';
import { DepartmentDialog } from '@/components/dialogs/DepartmentDialog';
import { OfficeDialog } from '@/components/dialogs/OfficeDialog';
import { ProductDialog } from '@/components/dialogs/ProductDialog';
import { FlowDialog } from '@/components/dialogs/FlowDialog';
import { TaskDialog } from '@/components/dialogs/TaskDialog';
import { Bookshelf } from '@/components/Bookshelf';
import { SettingsPage } from '@/components/settings/SettingsPage';

/**
 * 画面全体。上から、フロアの表示枠（Area）、高さを変えるつまみ、連携セッションとタスクの枠（ListPanel）。
 * モーダル（部署／Claude のメニューなど／プロダクト／フロー／タスク）と本棚パネルは最後に置く。
 * 設定ページ（#/settings）は、その上に全面で重ねる。
 */
export function App({ scenarios }: { scenarios: Scenario[] }) {
  const { scene, state, dispatch, actions } = useApp();
  const settings = useSettingsOpen();

  // Mac アプリに、いまのショートカットキーを渡す
  useEffect(() => void sendShortcuts(), []);

  // 設定ページに隠れるモーダルと本棚は閉じ、戻ったら設定のボタンにフォーカスを戻す
  const wasOpen = useRef(settings);
  useEffect(() => {
    if (settings) {
      dispatch({ type: 'dialog/close' });
      dispatch({ type: 'department/close' });
      dispatch({ type: 'bookshelf/close' });
    } else if (wasOpen.current) document.querySelector<HTMLElement>('.setlink')?.focus();
    wasOpen.current = settings;
  }, [settings, dispatch]);

  // 開発時はコンソールからシーン・ストア・操作を触れるようにする（常に最新に差し替える）
  useEffect(() => {
    if (import.meta.env.DEV) Object.assign(window, { __claudeOffice: { scene, state, actions } });
  }, [scene, state, actions]);

  return (
    <>
      <div className="app" inert={settings}>
        <Area scenarios={scenarios} />
        <SplitHandle />
        <ListPanel />
      </div>
      <DepartmentDialog />
      <OfficeDialog />
      <ProductDialog />
      <FlowDialog />
      <TaskDialog />
      <Bookshelf />
      {settings ? <SettingsPage /> : null}
    </>
  );
}
