import { useApp } from '@/app/AppContext';

/** フロアの下の行：「部署を追加」 */
export function OfficeBar() {
  const { dispatch } = useApp();
  return (
    <div className="obar">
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
