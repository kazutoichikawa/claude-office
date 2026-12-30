import { useEffect, useState, type ReactNode } from 'react';
import { useApp } from '@/app/AppContext';
import type { ZoneLayout } from '@/game/world/officeLayout';
import { CLAUDE_NAME_MAX, SEATS_PER_DEPARTMENT, validateClaudeName } from '@/domain/rules';
import { claudeCodeOpenUrl, STATE_LOOK, type HookCandidate } from '@/domain/sessionState';
import { crewOf } from '@/domain/taskWork';
import { useUntilClosed } from '@/components/dialogs/Modal';
import type { Result } from '@/app/actions';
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
  const ccId = agent.session?.claudeCodeSessionId;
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
        {zone ? (
          <MenuItem
            icon="🕶"
            label="Claude Code と連携"
            sub={ccId ? `連携中（${ccId.slice(0, 8)}…）・状態がリアルタイムで変わる` : '動いている Claude Code のセッションを選ぶ'}
            disabled={!agent.session}
            onClick={() => nav.go({ kind: 'claudeCodePicker', agentId })}
          />
        ) : (
          <MenuItem icon="🏢" label="部署に入れる" sub="部署を選んで、その部屋へ移す" onClick={() => nav.go({ kind: 'assignDepartment', agentId })} />
        )}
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

/** 未配属の Claude を入れる部署を選ぶ */
export function AssignDepartment({ nav, agent }: Pick<AgentScreenProps, 'nav' | 'agent'>) {
  const { state, actions } = useApp();
  const untilClosed = useUntilClosed();
  const firstRef = useFocusOnMount<HTMLButtonElement>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const items = state.departments.map((d) => {
    const used = state.sessions.filter((s) => s.departmentId === d.id).length;
    return { d, used, full: used >= SEATS_PER_DEPARTMENT };
  });
  const firstOpen = items.findIndex((i) => !i.full);

  const pick = async (zoneId: string) => {
    setBusy(true);
    const res = await untilClosed(actions.assignDepartment(agent.id, zoneId));
    if (!res) return;
    setBusy(false);
    if (res.ok) return nav.close();
    setError(res.error);
  };

  return (
    <>
      <DialogHeader title={`${agent.name} を部署に入れる`} onClose={nav.close} />
      {items.length ? null : <p className="dnote">部署がまだありません。先に部署を追加してください。</p>}
      <div className="dmenu" role="menu">
        {items.map(({ d, used, full }, i) => (
          <MenuItem
            key={d.id}
            buttonRef={i === firstOpen ? firstRef : undefined}
            icon="🏢"
            label={d.name}
            sub={full ? `満席（${used}/${SEATS_PER_DEPARTMENT}席）` : `${used}/${SEATS_PER_DEPARTMENT}席`}
            disabled={full || busy}
            onClick={() => void pick(d.id)}
          />
        ))}
      </div>
      <ErrorLine error={error} />
      <div className="dfoot">
        <button type="button" className="dbtn" disabled={busy} onClick={() => nav.go({ kind: 'agentMenu', agentId: agent.id })}>
          ← 戻る
        </button>
      </div>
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

type PickerData = { phase: 'loading' } | { phase: 'failed'; message: string } | { phase: 'ready'; list: HookCandidate[] };

/** Claude Code のセッションを選んで連携する（直近にフックを送ってきたセッションの一覧） */
export function ClaudeCodePicker({ nav, zone, agent }: AgentScreenProps) {
  const { state, actions } = useApp();
  const untilClosed = useUntilClosed();
  const [data, setData] = useState<PickerData>({ phase: 'loading' });
  /** 読み直すたびに増やす（更新ボタン・保存の失敗） */
  const [reload, setReload] = useState(0);
  const [error, setError] = useState('');
  /** 保存中の候補（null は連携の解除） */
  const [saving, setSaving] = useState<string | null | undefined>(undefined);
  const session = agent.session;
  const agentId = agent.id;

  /** 一覧を読み直す（読み込み中の表示に戻す） */
  const refresh = () => {
    setData({ phase: 'loading' });
    setReload((n) => n + 1);
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: reload は「更新」を押したときの読み直しの合図
  useEffect(() => {
    let alive = true;
    actions.claudeCodeCandidates().then(
      (list) => alive && setData({ phase: 'ready', list }),
      (e: unknown) => alive && setData({ phase: 'failed', message: e instanceof Error ? e.message : '一覧を読み込めませんでした' }),
    );
    return () => {
      alive = false;
    };
  }, [actions, reload]);

  const header = <DialogHeader zone={zone} title={`${agent.name} を Claude Code と連携`} onClose={nav.close} />;
  const lead = (
    <p className="dlead">この Claude の見た目を、選んだ Claude Code のセッションの状態（処理中・承認待ちなど）に合わせてリアルタイムで変えます。</p>
  );
  if (!session) return null;
  if (data.phase !== 'ready') {
    return (
      <>
        {header}
        {lead}
        <p className="dnote">{data.phase === 'failed' ? data.message : '読み込んでいます…'}</p>
      </>
    );
  }

  const pick = async (ccId: string | null) => {
    setSaving(ccId);
    const res: Result | null = await untilClosed(actions.linkClaudeCode(agentId, ccId));
    if (!res) return;
    setSaving(undefined);
    if (res.ok) return nav.go({ kind: 'agentMenu', agentId });
    setError(res.error);
    refresh();
  };
  const busy = saving !== undefined;

  return (
    <PickerList
      header={header}
      lead={lead}
      list={data.list}
      sessionId={session.id}
      claudeCodeSessionId={session.claudeCodeSessionId}
      titleOf={(id) => state.sessions.find((s) => s.id === id && s.departmentId !== null)?.title}
      busy={busy}
      saving={saving}
      error={error}
      onPick={(id) => void pick(id)}
      onBack={() => nav.go({ kind: 'agentMenu', agentId })}
      onReload={() => {
        setError('');
        refresh();
      }}
    />
  );
}

function PickerList(props: {
  header: ReactNode;
  lead: ReactNode;
  list: HookCandidate[];
  sessionId: string;
  claudeCodeSessionId?: string;
  titleOf: (sessionId: string) => string | undefined;
  busy: boolean;
  saving: string | null | undefined;
  error: string;
  onPick: (ccId: string | null) => void;
  onBack: () => void;
  onReload: () => void;
}) {
  const { list, busy, saving } = props;
  const items = list.map((c) => {
    const mine = c.claudeCodeSessionId === props.claudeCodeSessionId || c.linkedTo === props.sessionId;
    const other = !mine && c.linkedTo ? props.titleOf(c.linkedTo) : undefined;
    const folder = c.cwd ? (c.cwd.split('/').filter(Boolean).pop() ?? c.cwd) : 'フォルダ不明';
    const state = c.status ? STATE_LOOK[c.status].label : c.lastEvent;
    const sub = [c.cwd ?? '', `${state}・${timeAgo(c.lastAt)}`, mine ? 'この Claude と連携中' : other ? `「${other}」と連携中` : '']
      .filter(Boolean)
      .join('\n');
    return { c, mine, folder, disabled: mine || !!other, sub };
  });
  /** 最初の押せる候補（無ければ戻る）にフォーカス */
  const firstEnabled = items.findIndex((x) => !x.disabled);
  const firstRef = useFocusOnMount<HTMLButtonElement>();
  const backRef = useFocusOnMount<HTMLButtonElement>();

  return (
    <>
      {props.header}
      {props.lead}
      {!list.length ? (
        <p className="dnote">
          まだ Claude Code からのフックが届いていません。連携したい Claude Code のセッションで何か操作する（メッセージを送るなど）と、ここに出てきます。
        </p>
      ) : null}
      <div className="dmenu" role="menu">
        {items.map(({ c, mine, folder, disabled, sub }, i) => (
          <MenuItem
            key={c.claudeCodeSessionId}
            buttonRef={i === firstEnabled ? firstRef : undefined}
            icon={mine ? '✅' : '🕶'}
            label={`${folder}（${c.claudeCodeSessionId.slice(0, 8)}…）`}
            sub={saving === c.claudeCodeSessionId ? '保存しています…' : sub}
            pre
            disabled={disabled || busy}
            onClick={() => props.onPick(c.claudeCodeSessionId)}
          />
        ))}
        {props.claudeCodeSessionId ? (
          <MenuItem
            buttonRef={firstEnabled < 0 ? firstRef : undefined}
            icon="⛓"
            label="連携を解除"
            sub={saving === null ? '保存しています…' : '状態の連動をやめ、未連携に戻す'}
            danger
            disabled={busy}
            onClick={() => props.onPick(null)}
          />
        ) : null}
      </div>
      <ErrorLine error={props.error} />
      <div className="dfoot">
        <button ref={firstEnabled < 0 && !props.claudeCodeSessionId ? backRef : undefined} type="button" className="dbtn" onClick={props.onBack}>
          ← 戻る
        </button>
        <button type="button" className="dbtn" onClick={props.onReload}>
          更新
        </button>
      </div>
    </>
  );
}

/** 「3分前」のような表示 */
function timeAgo(iso: string): string {
  const sec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (sec < 60) return 'たった今';
  if (sec < 3600) return `${Math.floor(sec / 60)}分前`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}時間前`;
  return `${Math.floor(sec / 86400)}日前`;
}
