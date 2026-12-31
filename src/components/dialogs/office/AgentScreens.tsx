import { useEffect, useState } from 'react';
import { useApp } from '@/app/AppContext';
import type { ZoneLayout } from '@/game/world/officeLayout';
import { CLAUDE_NAME_MAX, validateClaudeName } from '@/domain/rules';
import { agentStateOf } from '@/domain/sessionState';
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

/** すでにあるセッションの URL を貼って、未紐づけの Claude に登録する */
export function LinkUrl({ nav, zone, agent }: AgentScreenProps) {
  const { state, actions } = useApp();
  // タスクの担当なら、タスクの種別も合わせる
  const task = agent.session && crewOf(state.tasks).get(agent.session.id);
  // 貼る前に自動で紐づいたら、上書きしないように閉じる
  const linked = !!agent.session && agentStateOf(agent.session) !== 'unlinked';
  useEffect(() => {
    if (linked) nav.close();
  }, [linked, nav]);
  return (
    <UrlForm
      nav={nav}
      zone={zone}
      title={titleOf(agent, zone)}
      lead={`「${agent.name}」に紐づけるセッション（チャット・Cowork など）の URL を貼ってください。`}
      fieldName="セッションの URL"
      onBack={nav.close}
      backLabel="キャンセル"
      clipboard
      submit={(url) => (task ? actions.linkTask(task.id, url) : actions.linkSession(agent.id, url, false))}
    />
  );
}
