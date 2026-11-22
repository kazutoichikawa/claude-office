import { useEffect, useRef, useState } from 'react';
import { useApp } from '../../../app/AppContext';
import type { ZoneLayout } from '../../../game/world/officeLayout';
import type { NewSessionKind } from '../../../domain/types';
import { CLAUDE_NAME_MAX, validateClaudeName } from '../../../domain/rules';
import { useUntilClosed } from '../Modal';
import { DialogHeader, ErrorLine, UrlForm, useFieldForm, useFocusOnMount, type AgentInfo, type Nav } from './parts';

const KIND_LABEL: Record<NewSessionKind, string> = { code: 'Code', chat: 'チャット', cowork: 'Cowork' };
const KIND_HINT: Record<NewSessionKind, string> = {
  code: 'Claude Code（送信すると自動で紐づく）',
  chat: 'チャット（URL を貼って紐づける）',
  cowork: 'Cowork（URL を貼って紐づける）',
};

/** ＋ セッションを追加：名前と種類を決め、Claude Desktop で始める */
export function AddSession(props: { nav: Nav; zone: ZoneLayout; initialValue?: string; initialKind?: NewSessionKind; initialError?: string }) {
  const { nav, zone } = props;
  const zoneId = zone.dept.id;
  const { actions } = useApp();
  const untilClosed = useUntilClosed();
  const [value, setValue] = useState(() => props.initialValue ?? actions.suggestName(zoneId));
  const [kind, setKind] = useState<NewSessionKind>(props.initialKind ?? 'code');
  const { inputRef, error, setError, busy, setBusy, fail } = useFieldForm(props.initialError, true);

  const onSubmit = async () => {
    const check = validateClaudeName(value);
    if (!check.ok) return fail(check.error);
    const k = kind;
    setBusy(true);
    const res = await untilClosed(actions.addSession(zoneId, check.name, k));
    if (!res) return;
    if (!res.ok) return fail(res.error);
    actions.openUrl(res.openUrl);
    if (k === 'code') return nav.go({ kind: 'codeWaiting', agentId: res.agentId, openUrl: res.openUrl });
    nav.go({ kind: 'newChatUrl', agentId: res.agentId, sessionKind: k, openUrl: res.openUrl });
  };

  return (
    <>
      <DialogHeader zone={zone} title={`${zone.dept.name} に Claude を追加`} onClose={nav.close} />
      <form
        className="dform"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void onSubmit();
        }}
      >
        <p className="dlead">
          新しい Claude の名前と種類を決めてください。Claude Desktop に新しいセッションを開きます（最初のメッセージは入力欄に入るので、送信してください）。
        </p>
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
        <fieldset className="dkinds">
          <legend className="dfieldname">種類</legend>
          {(['code', 'chat', 'cowork'] as const).map((k) => (
            <label key={k} className="dkind">
              <input type="radio" name="kind" value={k} checked={k === kind} onChange={() => setKind(k)} />
              <span className="dtext">
                <span className="dlabel">{KIND_LABEL[k]}</span>
                <span className="dsub">{KIND_HINT[k]}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <ErrorLine error={error} />
        <div className="dfoot">
          <button type="button" className="dbtn" disabled={busy} onClick={nav.close}>
            キャンセル
          </button>
          <button type="submit" className="dbtn primary" disabled={busy}>
            {busy ? '追加しています…' : '追加して Desktop で開く'}
          </button>
        </div>
      </form>
    </>
  );
}

/** Code：送信されるのを待つ。フックで紐づいたら（session-linked でセッションが差し替わったら）閉じる */
export function CodeWaiting({ nav, zone, agent, openUrl }: { nav: Nav; zone: ZoneLayout; agent: AgentInfo; openUrl: string }) {
  const { actions } = useApp();
  const closeRef = useFocusOnMount<HTMLButtonElement>();
  const linked = !!(agent.session?.claudeCodeSessionId || agent.session?.claudeCodeConnected);
  const linkedAtStart = useRef(linked);
  useEffect(() => {
    if (linked && !linkedAtStart.current) nav.close();
  }, [linked, nav]);

  return (
    <>
      <DialogHeader zone={zone} title={`${agent.name}（${zone.dept.name}）`} onClose={nav.close} />
      <p className="dlead">{`Claude Desktop に新しい Code セッションを開きました。入力欄のメッセージを送信すると、自動で「${agent.name}」に紐づきます。`}</p>
      <p className="dnote dwait" role="status">
        ⏳ 送信を待っています…
      </p>
      <p className="dnote">閉じても、送信すれば裏で紐づきます。メッセージ末尾の [claude-company:…] は紐づけの目印なので消さないでください。</p>
      <div className="dfoot">
        <button type="button" className="dbtn" onClick={() => actions.openUrl(openUrl)}>
          Desktop をもう一度開く
        </button>
        <button ref={closeRef} type="button" className="dbtn primary" onClick={nav.close}>
          閉じる
        </button>
      </div>
    </>
  );
}

/** チャット・Cowork：開いたセッションの URL を貼ってもらう */
export function NewChatUrl({ nav, zone, agent, sessionKind, openUrl }: { nav: Nav; zone: ZoneLayout; agent: AgentInfo; sessionKind: NewSessionKind; openUrl: string }) {
  const { actions } = useApp();
  const what = sessionKind === 'cowork' ? 'Cowork のタスク' : 'チャット';
  return (
    <UrlForm
      nav={nav}
      zone={zone}
      title={`${agent.name}（${zone.dept.name}）`}
      lead={`Claude Desktop に新しい${what}を開きました。入力欄のメッセージを送信して会話が始まったら、その URL をここに貼ってください（最初の返答でも案内されます）。`}
      fieldName={`${what}の URL`}
      backLabel="あとで"
      onBack={nav.close}
      clipboard
      submit={(url) => actions.linkSession(agent.id, url, false)}
      afterField={
        <button type="button" className="dbtn dlinkbtn" onClick={() => actions.openUrl(openUrl)}>
          Desktop をもう一度開く
        </button>
      }
    />
  );
}
