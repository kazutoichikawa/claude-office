import { useEffect, useRef, useState } from 'react';
import { useApp } from '@/app/AppContext';
import { waitingDialog } from '@/app/store';
import type { ZoneLayout } from '@/game/world/officeLayout';
import type { StartKind } from '@/domain/types';
import { CLAUDE_NAME_MAX, validateClaudeName } from '@/domain/rules';
import { useUntilClosed } from '@/components/dialogs/Modal';
import { DialogHeader, ErrorLine, UrlForm, useFieldForm, useFocusOnMount, type AgentInfo, type Nav } from '@/components/dialogs/parts';

const KIND_LABEL: Record<StartKind, string> = { code: 'Code', chat: 'チャット', cowork: 'Cowork', scheduler: 'スケジュール' };
const KIND_HINT: Record<StartKind, string> = {
  code: 'Claude Code（送信すると自動で紐づく）',
  chat: 'チャット（送信すると自動で紐づく）',
  cowork: 'Cowork（送信すると自動で紐づく）',
  scheduler: 'スケジュール（Cowork に頼んで作る。できると自動で紐づく）',
};

/** ＋ セッションを追加：名前と種類を決め、Claude Desktop で始める */
export function AddSession(props: { nav: Nav; zone: ZoneLayout }) {
  const { nav, zone } = props;
  const zoneId = zone.dept.id;
  const { actions } = useApp();
  const untilClosed = useUntilClosed();
  const [value, setValue] = useState(() => actions.suggestName(zoneId));
  const [kind, setKind] = useState<StartKind>('code');
  const { inputRef, error, setError, busy, setBusy, fail } = useFieldForm(true);

  const onSubmit = async () => {
    const check = validateClaudeName(value);
    if (!check.ok) return fail(check.error);
    const k = kind;
    setBusy(true);
    const res = await untilClosed(actions.addSession(zoneId, check.name, k));
    if (!res) return;
    if (!res.ok) return fail(res.error);
    actions.openUrl(res.openUrl);
    nav.go(waitingDialog(k, res.agentId, res.openUrl));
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
          {(['code', 'chat', 'cowork', 'scheduler'] as const).map((k) => (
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
export function CodeWaiting({ nav, zone, agent, openUrl }: { nav: Nav; zone?: ZoneLayout; agent: AgentInfo; openUrl: string }) {
  const { actions } = useApp();
  const closeRef = useFocusOnMount<HTMLButtonElement>();
  const linked = !!(agent.session?.claudeCodeSessionId || agent.session?.claudeCodeConnected);
  const linkedAtStart = useRef(linked);
  useEffect(() => {
    if (linked && !linkedAtStart.current) nav.close();
  }, [linked, nav]);

  return (
    <>
      <DialogHeader zone={zone} title={zone ? `${agent.name}（${zone.dept.name}）` : agent.name} onClose={nav.close} />
      <p className="dlead">{`Claude Desktop に新しい Code セッションを開きました。入力欄のメッセージを送信すると、自動で「${agent.name}」に紐づきます。`}</p>
      <p className="dnote dwait" role="status">
        ⏳ 送信を待っています…
      </p>
      <p className="dnote">送信する前に「{agent.name}」を書き換えると、その名前になります。閉じても、送信すれば裏で紐づきます。メッセージ末尾の [claude-office:…] は紐づけの目印なので消さないでください。</p>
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

/** チャット・Cowork・スケジュール：送信されるのを待つ。紐づいたら閉じる。だめなときは URL を貼ってもらう */
export function NewChatUrl({ nav, zone, agent, sessionKind, openUrl }: { nav: Nav; zone?: ZoneLayout; agent: AgentInfo; sessionKind: StartKind; openUrl: string }) {
  const { actions } = useApp();
  const [pasting, setPasting] = useState(false);
  const closeRef = useFocusOnMount<HTMLButtonElement>();
  const schedule = sessionKind === 'scheduler';
  const what = schedule ? 'スケジュールのタスク' : sessionKind === 'cowork' ? 'Cowork のタスク' : 'チャット';
  const title = zone ? `${agent.name}（${zone.dept.name}）` : agent.name;
  const linked = !!agent.session?.url;
  useEffect(() => {
    if (linked) nav.close();
  }, [linked, nav]);

  if (pasting) {
    return (
      <UrlForm
        nav={nav}
        zone={zone}
        title={title}
        lead={`${schedule ? 'できた' : '始まった'}${what}の URL を貼ってください。`}
        fieldName={`${what}の URL`}
        onBack={() => setPasting(false)}
        clipboard
        submit={(url) => actions.linkSession(agent.id, url, false)}
      />
    );
  }
  return (
    <>
      <DialogHeader zone={zone} title={title} onClose={nav.close} />
      <p className="dlead">{schedule ? `Claude Desktop に Cowork を開きました。入力欄のメッセージを送信し、いつ・何をするかを伝えてください。スケジュールができると、自動で「${agent.name}」に紐づきます。` : `Claude Desktop に新しい${what}を開きました。入力欄のメッセージを送信すると、自動で「${agent.name}」に紐づきます。`}</p>
      <p className="dnote dwait" role="status">
        {schedule ? '⏳ スケジュールができるのを待っています…' : '⏳ 送信を待っています…'}
      </p>
      <p className="dnote">
        {schedule ? '閉じても、30分以内にできれば裏で紐づきます（少し時間がかかります）。' : `送信する前に「${agent.name}」を書き換えると、その名前になります。閉じても、送信すれば裏で紐づきます（少し時間がかかります）。`}
      </p>
      <button type="button" className="dbtn dlinkbtn" onClick={() => setPasting(true)}>
        自動で紐づかないとき（URL を貼る）
      </button>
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
