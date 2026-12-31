import type { SessionKind } from '@/domain/sessionState';

const LOOK: Record<Exclude<SessionKind, 'none'>, { label: string; path: string }> = {
  /** 吹き出し */
  chat: { label: 'チャット', path: 'M12 4c5 0 9 3.2 9 7.3s-4 7.3-9 7.3c-1.2 0-2.3-.2-3.3-.5L4 20l1.3-3.8C3.9 14.9 3 13.2 3 11.3 3 7.2 7 4 12 4z' },
  /** </> */
  code: { label: 'Code', path: 'M7 7l-5 5 5 5M17 7l5 5-5 5M14 4l-4 16' },
  /** 時計 */
  scheduler: { label: 'スケジュール', path: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3.5 2' },
  /** 2人 */
  cowork: { label: 'Cowork', path: 'M9 4a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM2.5 20v-1.5a4.5 4.5 0 0 1 4.5-4.5h4a4.5 4.5 0 0 1 4.5 4.5V20M16 4.3a3.5 3.5 0 0 1 0 6.5M18.5 14.3a4.5 4.5 0 0 1 3 4.2V20' },
};

/** セッションの種類の名前。決まっていなければ空 */
export const kindLabel = (kind: SessionKind): string => (kind === 'none' ? '' : LOOK[kind].label);

/** セッションの種類を、その Claude の色のアイコンで出す（オフィスとタスクの一覧で共通）。種類が決まっていなければ、色の四角だけ */
export function KindIcon({ kind, color, label: name }: { kind: SessionKind; color: string; /** 読み上げる名前。省けば種類の名前 */ label?: string }) {
  if (kind === 'none') return <i className="slcolor" style={{ background: color }} />;
  const { label, path } = LOOK[kind];
  return (
    <svg className="slkind" viewBox="0 0 24 24" role="img" aria-label={name ?? label} style={{ color }}>
      <path d={path} />
    </svg>
  );
}
