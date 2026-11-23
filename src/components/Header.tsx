import { useApp } from '../app/AppContext';
import { useSeatOrder } from '../app/useOfficeScene';

/** ヘッダー：ロゴと、稼働中の Claude の人数 */
export function Header() {
  const { scene } = useApp();
  const { activeCount } = useSeatOrder();
  return (
    <header className="top">
      <div className="space">
        <div className="logo" aria-hidden="true">
          🏢
        </div>
        <div>
          <b>Claudeのオフィス</b>
        </div>
      </div>
      <div className="online">
        <i className="dot" />
        <span id="activeCount">{scene ? `${activeCount}人のClaudeが稼働中` : ''}</span>
      </div>
    </header>
  );
}
