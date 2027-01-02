import { useEffect, useState } from 'react';
import { useApp } from '@/app/AppContext';
import type { ZoneLayout } from '@/game/world/officeLayout';
import { CLAUDE_NAME_MAX, validateClaudeName } from '@/domain/rules';
import { kindLabel } from '@/components/KindIcon';
import { agentStateOf, sessionKindOf } from '@/domain/sessionState';
import { crewOf } from '@/domain/taskWork';
import { ConfirmFooter, DialogHeader, ErrorLine, RenameForm, UrlForm, type AgentInfo, type Nav } from '@/components/dialogs/parts';

interface AgentScreenProps {
  nav: Nav;
  /** 未配属の Claude には無い */
  zone?: ZoneLayout;
  agent: AgentInfo;
}

const placeOf = (zone: ZoneLayout | undefined) => zone?.dept.name ?? '未配属';
const titleOf = (agent: AgentInfo, zone: ZoneLayout | undefined) => `${agent.name}（${placeOf(zone)}）`;

/** Claude の名前の変更 */
export function RenameAgent({ nav, zone, agent }: AgentScreenProps) {
  const { actions } = useApp();
  return (
    <RenameForm nav={nav} zone={zone} title={titleOf(agent, zone)} fieldName="Claude の名前" name={agent.name} max={CLAUDE_NAME_MAX} validate={validateClaudeName} submit={(name) => actions.renameSession(agent.id, name)} />
  );
}

/** セッション削除の確認 */
export function DeleteSession({ nav, zone, agent }: AgentScreenProps) {
  const { actions } = useApp();
  const [error, setError] = useState('');
  const linked = !!agent.session?.url;
  return (
    <>
      <DialogHeader zone={zone} title={titleOf(agent, zone)} onClose={nav.close} />
      <p className="dlead">{`「${agent.name}」（${placeOf(zone)}）のセッションを削除します。${zone ? 'Claude も消えます。' : 'Claude も消え、自動では戻りません。'}この操作は元に戻せません。`}</p>
      <p className="dnote">
        {linked
          ? 'Claude Desktop 側のセッションは自動では削除できません。削除後に Claude Desktop でそのセッションを開くので、そこで削除してください。'
          : 'この Claude には Claude Desktop のセッションが紐づいていないので、このアプリの記録だけを削除します。'}
      </p>
      <ErrorLine error={error} />
      <ConfirmFooter
        backLabel="キャンセル"
        onBack={nav.close}
        onOk={() => actions.deleteSession(agent.id)}
        onError={setError}
        onDone={nav.close}
      />
    </>
  );
}

/** すでにあるセッションの URL を貼って、Claude に登録する。もう紐づいていれば、そのセッションに付け替える */
export function LinkUrl({ nav, zone, agent }: AgentScreenProps) {
  const { state, actions } = useApp();
  // タスクの担当なら、タスクの種別も合わせる
  const task = agent.session && crewOf(state.tasks).get(agent.session.id);
  const linked = !!agent.session && agentStateOf(agent.session) !== 'unlinked';
  /** 開いたときから紐づいていた */
  const [relink] = useState(linked);
  // 貼る前に自動で紐づいたら、上書きしないように閉じる
  useEffect(() => {
    if (linked && !relink) nav.close();
  }, [linked, relink, nav]);
  return (
    <UrlForm
      nav={nav}
      zone={zone}
      title={titleOf(agent, zone)}
      lead={relink ? `「${agent.name}」のセッション（いまは${kindLabel(sessionKindOf(agent.session))}）を、貼った URL のセッションに付け替えます。見た目も、URL の種類（チャット・Cowork・スケジュール・Code）に合わせて変わります。前のセッションは Claude Desktop に残ります。` : `「${agent.name}」に紐づけるセッション（チャット・Cowork など）の URL を貼ってください。`}
      okLabel={relink ? '付け替える' : undefined}
      fieldName="セッションの URL"
      onBack={nav.close}
      backLabel="キャンセル"
      clipboard
      submit={(url) => (task ? actions.linkTask(task.id, url) : actions.linkSession(agent.id, url, false))}
    />
  );
}
