import { useApp } from '@/app/AppContext';
import { useShortcuts } from '@/app/shortcuts';
import { useSeatOrder } from '@/app/useOfficeScene';
import { shortcutText } from '@/domain/shortcuts';

/** 一覧の枠のいちばん下の行：稼働中の Claude の人数と、足すボタン（オフィスなら部署、タスクならタスク。タスクを読み込めるまでは出さない） */
export function OfficeBar() {
  const { state, scene, dispatch } = useApp();
  const { activeCount } = useSeatOrder();
  const { keys } = useShortcuts();
  return (
    <div className="obar">
      <div className="online">
        <i className="dot" />
        <span>{scene ? `${activeCount}人のClaudeが稼働中` : ''}</span>
      </div>
      {state.view === 'sessions' ? (
        <button
          type="button"
          className="zadd"
          aria-haspopup="dialog"
          onClick={() => dispatch({ type: 'dialog/open', dialog: { kind: 'createDepartment' } })}
        >
          ＋ 部署を追加
        </button>
      ) : state.tasks ? (
        <button
          type="button"
          className="zadd tkadd"
          title={`タスクを追加（${shortcutText(keys.newTask)}）`}
          aria-haspopup="dialog"
          onClick={() => dispatch({ type: 'dialog/open', dialog: { kind: 'taskForm' } })}
        >
          ＋ タスクを追加
        </button>
      ) : null}
    </div>
  );
}
