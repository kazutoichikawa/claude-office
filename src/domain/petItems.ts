import type { LatestRuns } from '@/domain/latestRun';
import { agentStateOf, sessionOpenUrl, STATE_LOOK } from '@/domain/sessionState';
import type { AgentState, Session } from '@/domain/types';
import { newestUnread, type UnreadMap } from '@/domain/unread';

/** 画面の下を歩く Claude くんのまわりに出す吹き出し1つ（1セッションに1つ） */
export interface PetItem {
  sessionId: string;
  title: string;
  /** action=利用者の対応が要る、unread=まだ読んでいない返答がある */
  kind: 'action' | 'unread';
  /** action のときの絵文字 */
  emoji: string | null;
  label: string;
  /** Claude Desktop で開くリンク。無ければオフィスを開く */
  url: string | null;
}

/** 急ぐ順 */
const ORDER: AgentState[] = ['awaiting_approval', 'awaiting_input', 'unlinked'];

/** 吹き出しの一覧。対応が要るもの（急ぐ順）、未読（新しい順）の順。両方に当てはまるセッションは、対応が要るほうだけ。linkOptional は、紐づいていなくても ❗ を出さないセッション（エピックの担当）。runs は、スケジュールのタスクの最新の回 */
export function petItems(sessions: Session[], unread: UnreadMap, linkOptional: ReadonlySet<string> = new Set(), runs: LatestRuns = {}): PetItem[] {
  const actions = ORDER.flatMap((state) =>
    sessions
      .filter((s) => agentStateOf(s) === state && !(state === 'unlinked' && linkOptional.has(s.id)))
      .map((s): PetItem => ({ sessionId: s.id, title: s.title, kind: 'action', emoji: STATE_LOOK[state].emoji, label: STATE_LOOK[state].label, url: sessionOpenUrl(s, runs[s.id]?.url) })),
  );
  const shown = new Set(actions.map((a) => a.sessionId));
  const updates = newestUnread(unread).flatMap((id): PetItem[] => {
    const s = sessions.find((x) => x.id === id);
    const url = s && !shown.has(id) && sessionOpenUrl(s, runs[id]?.url ?? unread[id].url);
    return s && url ? [{ sessionId: id, title: s.title, kind: 'unread', emoji: null, label: '未読の返答', url }] : [];
  });
  return [...actions, ...updates];
}
