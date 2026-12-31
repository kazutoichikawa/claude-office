import { useEffect, useRef } from 'react';
import type { Scenario } from '@/domain/types';
import { useApp } from '@/app/AppContext';
import { useSettingsOpen } from '@/app/page';
import { sendShortcuts } from '@/app/shortcuts';
import { Area } from '@/components/floor/Area';
import { ListPanel } from '@/components/ListPanel';
import { SplitHandle } from '@/components/SplitHandle';
import { OfficeDialog } from '@/components/dialogs/OfficeDialog';
import { ProductDialog } from '@/components/dialogs/ProductDialog';
import { TaskDialog } from '@/components/dialogs/TaskDialog';
import { FloatingMenu } from '@/components/FloatingMenu';
import { Bookshelf } from '@/components/Bookshelf';
import { SettingsPage } from '@/components/settings/SettingsPage';

/**
 * 画面全体。上から、フロアの表示枠（Area）、高さを変えるつまみ、連携セッションとタスクの枠（ListPanel）。
 * モーダル（部署・Claude／プロダクト／タスク）と、浮かぶ本棚パネル・メニューは最後に置く。
 * 設定ページ（#/settings）は、その上に全面で重ねる。
 */
export function App({ scenarios }: { scenarios: Scenario[] }) {
  const { scene, state, dispatch, actions } = useApp();
  const settings = useSettingsOpen();

  // Mac アプリに、いまのショートカットキーを渡す
  useEffect(() => void sendShortcuts(), []);

  // 設定ページに隠れるモーダル・メニュー・本棚は閉じ、戻ったら設定のボタンにフォーカスを戻す
  const wasOpen = useRef(settings);
  useEffect(() => {
    if (settings) {
      dispatch({ type: 'dialog/close' });
      dispatch({ type: 'menu/close' });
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
      <OfficeDialog />
      <ProductDialog />
      <TaskDialog />
      <Bookshelf />
      <FloatingMenu />
      {settings ? <SettingsPage /> : null}
    </>
  );
}
