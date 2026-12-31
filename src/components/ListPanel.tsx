import { useEffect, useRef } from 'react';
import { useApp } from '@/app/AppContext';
import { HOME_HREF, SETTINGS_HREF, useSettingsOpen } from '@/app/page';
import type { View } from '@/app/store';
import { listenShortcuts, useShortcuts } from '@/app/shortcuts';
import { shortcutText } from '@/domain/shortcuts';
import { OfficeBar } from '@/components/OfficeBar';
import { SessionList } from '@/components/SessionList';
import { TaskBoard } from '@/components/tasks/TaskBoard';

/** 高さを決めていないときの、タスクの枠の高さの下限（px） */
const TASKS_MIN = 340;

/**
 * オフィスの下の枠。「オフィス」と「タスク」をタブで切り替える（オフィスも、タスクでは工場になる）。
 * セッションの一覧は、タスクを見ているあいだも control + ] / [ で選べるよう、隠すだけで残す
 */
export function ListPanel() {
  const { state, dispatch, actions } = useApp();
  const { listHeight, tasks, view: tab } = state;
  const settings = useSettingsOpen();
  const { keys } = useShortcuts();
  const panelRef = useRef<HTMLElement>(null);
  /** セッションの一覧の高さ。高さが自動のときも、タブを替えるたびにオフィスが伸び縮みしないよう、タスクも同じ高さにする */
  const autoHeight = useRef(0);
  const open = tasks?.filter((t) => t.status !== 'done').length;

  // 起動したときと、タスクを開くたびに読み直す（別の画面で変えた分が入る）
  // biome-ignore lint/correctness/useExhaustiveDependencies: tab が変わるたびに読む
  useEffect(() => {
    void actions.loadTasks();
  }, [actions, tab]);

  const pick = (next: View) => {
    if (tab === 'sessions') autoHeight.current = panelRef.current?.offsetHeight ?? 0;
    dispatch({ type: 'view/set', view: next });
  };

  // ショートカットキー（はじめは control + 1 / 2）で切り替える。タスクを追加するキー（control + ;）は、「タスク」に切り替えてから追加の画面を開く。モーダルや本棚を開いているあいだは、入力中のものを残すため切り替えない。設定ページからは、戻って切り替える
  const latest = useRef({ pick, settings, busy: false });
  latest.current = { pick, settings, busy: !!state.dialog || !!state.departmentId || !!state.bookshelf };
  useEffect(() => {
    return listenShortcuts(['sessions', 'tasks', 'newTask'], (next, e) => {
      e?.preventDefault();
      const now = latest.current;
      if (now.busy || e?.repeat) return;
      if (now.settings) window.location.hash = HOME_HREF;
      now.pick(next === 'sessions' ? 'sessions' : 'tasks');
      if (next === 'newTask') dispatch({ type: 'dialog/open', dialog: { kind: 'taskForm' } });
    });
  }, [dispatch]);
  const height = listHeight ?? (tab === 'tasks' ? Math.max(TASKS_MIN, autoHeight.current) : undefined);
  const tabButton = (id: View, label: string, keys: string, count?: number) => (
    <button
      type="button"
      role="tab"
      id={`sltab-${id}`}
      className="sltab"
      title={`${label}（${keys}）`}
      aria-selected={tab === id}
      aria-controls={`slpanel-${id}`}
      tabIndex={tab === id ? 0 : -1}
      onClick={() => pick(id)}
    >
      {label}
      {count ? <span>{count}</span> : null}
    </button>
  );

  return (
    <aside className="slist" aria-label="オフィスとタスク" ref={panelRef} style={{ height }}>
      <div className="sltop">
        <div
          className="sltabs"
          role="tablist"
          aria-label="表示の切り替え"
          onKeyDown={(e) => {
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
            const next = tab === 'sessions' ? 'tasks' : 'sessions';
            pick(next);
            document.getElementById(`sltab-${next}`)?.focus();
          }}
        >
          {tabButton('sessions', 'オフィス', shortcutText(keys.sessions))}
          {tabButton('tasks', 'タスク', shortcutText(keys.tasks), open)}
        </div>
        <a className="setlink" href={SETTINGS_HREF}>
          <i aria-hidden="true">⚙</i>設定
        </a>
      </div>
      <div className="slbody" role="tabpanel" id="slpanel-sessions" aria-labelledby="sltab-sessions" hidden={tab !== 'sessions'}>
        <SessionList />
      </div>
      {tab === 'tasks' ? (
        <div className="slbody" role="tabpanel" id="slpanel-tasks" aria-labelledby="sltab-tasks">
          <TaskBoard />
        </div>
      ) : null}
      <OfficeBar />
    </aside>
  );
}
