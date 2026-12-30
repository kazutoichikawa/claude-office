import { useEffect, useState } from 'react';
import { useApp } from '@/app/AppContext';
import type { ZoneLayout } from '@/game/world/officeLayout';
import { CLAUDE_NAME_MAX, validateClaudeName } from '@/domain/rules';
import { agentStateOf, claudeCodeOpenUrl } from '@/domain/sessionState';
import { crewOf } from '@/domain/taskWork';
import { useUntilClosed } from '@/components/dialogs/Modal';
import { ConfirmFooter, DialogHeader, ErrorLine, MenuItem, UrlForm, useFieldForm, useFocusOnMount, type AgentInfo, type Nav } from '@/components/dialogs/parts';

interface AgentScreenProps {
  nav: Nav;
  zone: ZoneLayout;
  agent: AgentInfo;
}

/** 未配属の Claude（部署なし）でも使う画面 */
type AnyAgentScreenProps = Omit<AgentScreenProps, 'zone'> & { zone?: ZoneLayout };

const placeOf = (zone: ZoneLayout | undefined) => zone?.dept.name ?? '未配属';
const titleOf = (agent: AgentInfo, zone: ZoneLayout | undefined) => `${agent.name}（${placeOf(zone)}）`;

/** Claude のメニュー */
export function AgentMenu({ nav, zone, agent }: AnyAgentScreenProps) {
  const { state, actions } = useApp();
  const firstRef = useFocusOnMount<HTMLButtonElement>();
  const agentId = agent.id;
  const sessionUrl = agent.session?.url;
  const projectUrl = zone?.dept.claudeProjectUrl;
  // Claude Code と連携済みなら、プロジェクトや URL が無くてもその Code セッションを開ける（吹き出しを押したときと同じ）
  const codeUrl = agent.session?.claudeCodeConnected ? claudeCodeOpenUrl(agent.session) : null;

  const task = agent.session && crewOf(state.tasks).get(agent.session.id);

  const check = () => {
    if (agent.session && actions.openSession(agent.session)) return nav.close();
    // 未配属で開くものが無いのは、タスクのために発行して、まだ送信していないもの。タスクから始める
    if (task) return nav.go({ kind: 'taskForm', taskId: task.id });
    if (!zone) return;
    if (projectUrl) return nav.go({ kind: 'sessionUrl', agentId });
    // 部署のプロジェクトがまだ無い → 先にプロジェクトを紐づけ、続けてセッションへ
    nav.go({ kind: 'projectForm', zoneId: zone.dept.id, agentId });
  };

  return (
    <>
      <DialogHeader zone={zone} title={titleOf(agent, zone)} onClose={nav.close} />
      <div className="dmenu" role="menu">
        <MenuItem
          buttonRef={firstRef}
          icon="👀"
          label="作業を確認する"
          sub={
            codeUrl
              ? '連携している Claude Code のセッションを開く'
              : sessionUrl
                ? 'Claude のセッションを開く'
                : task
                  ? 'タスクを開いて、セッションを始める'
                : projectUrl
                  ? 'プロジェクトでセッションを作成して紐づける'
                  : '部署のプロジェクトを紐づけてから、セッションを作成'
          }
          disabled={!agent.session}
          onClick={check}
        />
        {agent.session && agentStateOf(agent.session) === 'unlinked' ? (
          <MenuItem icon="🔗" label="URL を登録" sub="すでにあるセッションの URL を貼って紐づける" onClick={() => nav.go({ kind: 'linkUrl', agentId })} />
        ) : null}
        <MenuItem icon="✎" label="名前を変更" sub={`今の名前：${agent.name}`} onClick={() => nav.go({ kind: 'renameAgent', agentId })} />
        <MenuItem
          icon="🗑"
          label="セッションを削除"
          sub={zone ? 'この Claude を消す' : 'この Claude を消す（自動では戻らない）'}
          danger
          disabled={!agent.session}
          onClick={() => nav.go({ kind: 'deleteSession', agentId })}
        />
      </div>
      <ErrorLine />
    </>
  );
}

/** Claude の名前の変更 */
export function RenameAgent({ nav, zone, agent }: AnyAgentScreenProps) {
  const { actions } = useApp();
  const untilClosed = useUntilClosed();
  const [value, setValue] = useState(agent.name);
  const { inputRef, error, setError, busy, setBusy, fail } = useFieldForm(true);
  const back = () => nav.go({ kind: 'agentMenu', agentId: agent.id });

  const onSubmit = async () => {
    const check = validateClaudeName(value);
    if (!check.ok) return fail(check.error);
    setBusy(true);
    const res = await untilClosed(actions.renameSession(agent.id, check.name));
    if (!res) return;
    if (res.ok) return nav.close();
    fail(res.error);
  };

  return (
    <>
      <DialogHeader zone={zone} title={titleOf(agent, zone)} onClose={nav.close} />
      <form
        className="dform"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void onSubmit();
        }}
      >
        <p className="dlead">この Claude の新しい名前を入力してください。</p>
        <label className="dfield">
          <span className="dfieldname">Claude の名前</span>
          <input
            ref={inputRef}
            className="dinput"
            type="text"
            maxLength={CLAUDE_NAME_MAX}
            autoComplete="off"
            value={value}
            disabled={busy}
            aria-invalid={error ? 'true' : undefined}
            onChange={(e) => {
              setValue(e.target.value);
              setError('');
            }}
          />
        </label>
        <ErrorLine error={error} />
        <div className="dfoot">
          <button type="button" className="dbtn" disabled={busy} onClick={back}>
            ← 戻る
          </button>
          <button type="submit" className="dbtn primary" disabled={busy}>
            {busy ? '保存しています…' : '変更する'}
          </button>
        </div>
      </form>
    </>
  );
}

/** セッション削除の確認 */
export function DeleteSession({ nav, zone, agent }: AnyAgentScreenProps) {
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
        backLabel="← 戻る"
        onBack={() => nav.go({ kind: 'agentMenu', agentId: agent.id })}
        onOk={() => actions.deleteSession(agent.id)}
        onError={setError}
        onDone={nav.close}
      />
    </>
  );
}

/** すでにあるセッションの URL を貼って、未紐づけの Claude に登録する */
export function LinkUrl({ nav, zone, agent }: AnyAgentScreenProps) {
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
      onBack={() => nav.go({ kind: 'agentMenu', agentId: agent.id })}
      clipboard
      submit={(url) => (task ? actions.linkTask(task.id, url) : actions.linkSession(agent.id, url, false))}
    />
  );
}

/** Claude のセッション：部署のプロジェクトを開き（開くのは画面に入ったとき）、そこで始めたセッションの URL を貼る */
export function SessionUrl({ nav, zone, agent }: AgentScreenProps) {
  const { actions } = useApp();
  return (
    <UrlForm
      nav={nav}
      zone={zone}
      title={titleOf(agent, zone)}
      lead={`Claude Desktop で「${zone.dept.name}」のプロジェクトを開きました。そこで新しいチャット（Cowork ならタスク）を始めたら、その URL をここに貼ってください。「${agent.name}」のセッションとして紐づけます。`}
      fieldName="セッションの URL"
      onBack={() => nav.go({ kind: 'agentMenu', agentId: agent.id })}
      submit={(url) => actions.linkSession(agent.id, url)}
    />
  );
}
