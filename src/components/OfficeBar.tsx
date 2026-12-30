import { useApp } from '@/app/AppContext';
import { useSeatOrder } from '@/app/useOfficeScene';

/** フロアの下の行：稼働中の Claude の人数と「部署を追加」 */
export function OfficeBar() {
  const { scene, dispatch } = useApp();
  const { activeCount } = useSeatOrder();
  return (
    <div className="obar">
      <div className="online">
        <i className="dot" />
        <span>{scene ? `${activeCount}人のClaudeが稼働中` : ''}</span>
      </div>
      <button
        type="button"
        className="zadd"
        aria-haspopup="dialog"
        onClick={() => dispatch({ type: 'dialog/open', dialog: { kind: 'createDepartment' } })}
      >
        ＋ 部署を追加
      </button>
    </div>
  );
}
