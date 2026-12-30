import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp, useWorld } from '@/app/AppContext';
import { useSeatOrder } from '@/app/useOfficeScene';
import type { ZoneLayout } from '@/game/world/officeLayout';
import { FLOW_ARGS_MAX, validateFlow, type DepartmentFlow, type FlowRun } from '@/domain/flow';
import type { FlowInfo } from '@/services/dataSource';
import type { Session } from '@/domain/types';
import { Modal } from '@/components/dialogs/Modal';
import { DialogHeader, ErrorLine } from '@/components/dialogs/parts';

const TITLE_ID = 'fdlg-title';

const TRIGGER_LABEL: Record<FlowRun['trigger'], string> = { manual: 'アプリから', detected: '手で実行', flow: '前の工程から', webhook: 'Webhook' };
const STATUS_LOOK: Record<FlowRun['status'], { icon: string; label: string }> = {
  waiting: { icon: '📱', label: '承認待ち' },
  running: { icon: '⏳', label: '実行中' },
  succeeded: { icon: '✅', label: '完了' },
  failed: { icon: '⚠️', label: '失敗' },
};

const time = (iso: string) =>
  new Date(iso).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });

/**
 * 部署のフローの編集ダイアログ。
 * 部署の Claude Code のセッションごとに「実行するスキル」「追加の指示」「次のセッション」を決めて保存し、
 * 「フローを実行」で開始点の工程から順に動かす。下に直近の実行記録（結果は outputs/ のフォルダ）を出す
 */
export function FlowDialog() {
  const { state, dispatch } = useApp();
  const dialog = state.dialog?.kind === 'flow' ? state.dialog : null;
  const { zones } = useWorld();
  const zone = dialog ? zones.find((z) => z.dept.id === dialog.zoneId) : undefined;
  const missing = !!dialog && !zone;
  const open = !!dialog && !missing;

  const close = useCallback(() => dispatch({ type: 'dialog/close' }), [dispatch]);
  useEffect(() => {
    if (missing) close();
  }, [missing, close]);

  // 閉じるとストアの dialog は消えるので、開いているあいだ部署を覚えておく
  const lastZone = useRef<string | null>(null);
  if (dialog) lastZone.current = dialog.zoneId;
  const returnFocus = useCallback((): HTMLElement | null => {
    const id = lastZone.current;
    lastZone.current = null;
    return id ? document.querySelector<HTMLElement>(`[data-zone-card="${CSS.escape(id)}"] [data-role="flow"]`) : null;
  }, []);

  return (
    <Modal open={open} labelledBy={TITLE_ID} className="dlg fdlg" onClose={close} returnFocus={returnFocus}>
      {open && zone ? <FlowBody key={zone.dept.id} zone={zone} onClose={close} /> : null}
    </Modal>
  );
}

interface Draft {
  skill: string;
  args: string;
  next: Set<string>;
}

type Load = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; flow: FlowInfo; skills: string[] };

function FlowBody({ zone, onClose }: { zone: ZoneLayout; onClose: () => void }) {
  const { state, actions } = useApp();
  const zoneId = zone.dept.id;
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [runs, setRuns] = useState<FlowRun[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const rowsRef = useRef<HTMLDivElement>(null);

  const refreshRuns = useCallback(async () => {
    try {
      setRuns(await actions.getFlowRuns(zoneId));
    } catch {
      // 記録が読めなくても、そのまま
    }
  }, [actions, zoneId]);

  // 開いたら、フロー・スキル・実行記録を読む
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [flow, skills] = await Promise.all([actions.getFlow(zoneId), actions.getSkills(zoneId)]);
        if (!alive) return;
        const next: Record<string, Draft> = {};
        for (const id of flow.eligible) {
          const step = flow.steps.find((x) => x.sessionId === id);
          next[id] = {
            skill: step?.skill ?? '',
            args: step?.args ?? '',
            next: new Set(flow.edges.filter((e) => e.from === id).map((e) => e.to)),
          };
        }
        setDrafts(next);
        setLoad({ status: 'ready', flow, skills });
        void refreshRuns();
      } catch (e) {
        if (alive) setLoad({ status: 'error', message: e instanceof Error ? e.message : 'フローを読み込めませんでした' });
      }
    })();
    return () => {
      alive = false;
    };
  }, [actions, zoneId, refreshRuns]);

  // 読み込めたら最初の入力欄へ
  const ready = load.status === 'ready';
  useEffect(() => {
    if (ready) rowsRef.current?.querySelector('input')?.focus();
  }, [ready]);

  // 実行が始まった・終わった（この部署なら記録を読み直す）
  const lastRun = state.lastFlowRun;
  const seenRun = useRef(lastRun);
  useEffect(() => {
    if (seenRun.current === lastRun) return;
    seenRun.current = lastRun;
    if (lastRun && lastRun.departmentId === zoneId) void refreshRuns();
  }, [lastRun, zoneId, refreshRuns]);

  // 部署のセッション（席の順）
  const { byZone } = useSeatOrder();
  const sessions = useMemo<Session[]>(() => {
    const order = new Map((byZone[zoneId] ?? []).map((a, i) => [a.sessionId, i]));
    return state.sessions
      .filter((s) => s.departmentId === zoneId)
      .sort((a, b) => (order.get(a.id) ?? 99) - (order.get(b.id) ?? 99));
  }, [byZone, state.sessions, zoneId]);

  const header = <DialogHeader zone={zone} title={`${zone.dept.name} のフロー`} onClose={onClose} titleId={TITLE_ID} />;
  if (load.status === 'loading') {
    return (
      <>
        {header}
        <p className="dnote">読み込んでいます…</p>
      </>
    );
  }
  if (load.status === 'error') {
    return (
      <>
        {header}
        <p className="derr">{load.message}</p>
      </>
    );
  }

  const { flow, skills } = load;
  const eligible = new Set(flow.eligible);
  const code = sessions.filter((s) => eligible.has(s.id));
  const listId = `fskills-${zoneId}`;

  const patch = (id: string, p: Partial<Draft>) =>
    setDrafts((d) => {
      const cur = d[id];
      return cur ? { ...d, [id]: { ...cur, ...p } } : d;
    });
  const toggle = (from: string, to: string, on: boolean) => {
    const next = new Set(drafts[from]?.next);
    if (on) next.add(to);
    else next.delete(to);
    patch(from, { next });
  };

  const collect = (): DepartmentFlow => {
    const entries = sessions.flatMap((s) => {
      const d = drafts[s.id];
      return d ? [[s.id, d] as const] : [];
    });
    const steps = entries
      .filter(([, d]) => d.skill.trim())
      .map(([id, d]) => ({ sessionId: id, skill: d.skill.trim().replace(/^\//, ''), args: d.args }));
    const inFlow = new Set(steps.map((x) => x.sessionId));
    const edges = entries.flatMap(([from, d]) =>
      code.filter((t) => t.id !== from && d.next.has(t.id) && inFlow.has(from) && inFlow.has(t.id)).map((t) => ({ from, to: t.id })),
    );
    return { steps, edges };
  };

  const submit = async (andRun: boolean) => {
    const check = validateFlow(collect(), code.map((s) => s.id));
    if (!check.ok) return setError(check.error);
    if (andRun && !check.value.steps.length) return setError('スキルを決めたセッションがありません');
    setError('');
    setBusy(true);
    const saved = await actions.saveFlow(zoneId, check.value);
    if (saved.ok && andRun) {
      const started = await actions.runFlow(zoneId);
      if (!started.ok) setError(started.error);
    } else if (!saved.ok) setError(saved.error);
    setBusy(false);
    void refreshRuns();
  };

  const names = new Map(sessions.map((s) => [s.id, s.title]));

  return (
    <>
      {header}
      <p className="dlead">
        セッションごとに実行するスキルを決め、終わったら次に動くセッションを選びます。前のセッションの作業が終わる（Webhook が叩かれる・Code が使い終える）と、次のセッションが動きます。次が Code なら裏で自動実行、それ以外はスマホに通知して、承認ページからそのセッションで実行してもらいます。
      </p>
      <div className="frows" ref={rowsRef} onInput={() => setError('')}>
        {sessions.map((s) => {
          const mode = flow.modes[s.id];
          const title = (
            <h3 className="fname">
              {s.title}
              {mode ? <span className={`fmode ${mode}`}>{mode === 'auto' ? '自動（Code）' : 'スマホで承認'}</span> : null}
            </h3>
          );
          const d = drafts[s.id];
          if (!eligible.has(s.id) || !d) {
            return (
              <section key={s.id} className="frow fdisabled">
                {title}
                <p className="fnote">フローに入れられません（Claude Code と連携するか、セッションの URL を紐づけてください）</p>
              </section>
            );
          }
          const others = code.filter((t) => t.id !== s.id);
          const hook = flow.webhooks[s.id];
          return (
            <section key={s.id} className="frow">
              {title}
              <div className="fskill">
                <span className="fslash">/</span>
                <input
                  className="dinput"
                  type="text"
                  placeholder="スキル名（空ならフローに入れない）"
                  autoComplete="off"
                  spellCheck={false}
                  list={listId}
                  aria-label={`${s.title}が実行するスキル`}
                  value={d.skill}
                  onChange={(e) => patch(s.id, { skill: e.target.value })}
                />
              </div>
              <input
                className="dinput"
                type="text"
                placeholder="追加の指示（任意）"
                maxLength={FLOW_ARGS_MAX}
                aria-label={`${s.title}への追加の指示`}
                value={d.args}
                onChange={(e) => patch(s.id, { args: e.target.value })}
              />
              <div className="fnext">
                <span className="dfieldname">終わったら →</span>
                {others.map((t) => (
                  <label key={t.id} className="fchip">
                    <input type="checkbox" checked={d.next.has(t.id)} onChange={(e) => toggle(s.id, t.id, e.target.checked)} />
                    {t.title}
                  </label>
                ))}
                {others.length ? null : <span className="fnote">つなげるほかのセッションがありません</span>}
              </div>
              {hook ? <WebhookBox name={s.title} url={hook} /> : null}
            </section>
          );
        })}
      </div>
      <datalist id={listId}>
        {skills.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <ErrorLine error={error} />
      <div className="dfoot">
        <button type="button" className="dbtn" onClick={onClose}>
          閉じる
        </button>
        <div className="factions">
          <button type="button" className="dbtn" disabled={busy} onClick={() => void submit(false)}>
            保存
          </button>
          <button type="button" className="dbtn primary" disabled={busy} onClick={() => void submit(true)}>
            保存して実行
          </button>
        </div>
      </div>
      <p className="dnote">
        自動（Code）の工程は裏で実行し、そのセッションで許可済みの操作だけ行います。スマホで承認の工程は、プロンプトを作ってスマホ（ntfy）に通知し、承認ページからそのセッションを開いて実行してもらいます。各工程の Webhook が叩かれると完了になり、次へ進みます。前の工程の結果は次に渡し、outputs/ のフォルダにも残します。
        {flow.notify ? null : (
          <>
            <br />
            <strong>NTFY_TOPIC が未設定のため、スマホには通知されません（承認ページは実行の記録から開けます）。</strong>
          </>
        )}
      </p>
      <section className="fruns">
        <h3 className="zprodh">実行の記録</h3>
        {runs ? (
          <ul className="frunlist">
            {runs.length ? null : <li className="pempty">まだ実行していません</li>}
            {runs.map((r) => {
              const look = STATUS_LOOK[r.status];
              return (
                <li key={r.id} className={`frun ${r.status}`}>
                  <div className="frunhead">
                    <span>{`${look.icon} ${names.get(r.sessionId) ?? '（削除済み）'}`}</span>
                    <code>{`/${r.skill}`}</code>
                    <span className="fmeta">{`${look.label}・${TRIGGER_LABEL[r.trigger]}・${time(r.startedAt)}`}</span>
                  </div>
                  {r.outputDir ? <div className="fpath">{r.outputDir}</div> : null}
                  {r.approvalToken && (r.status === 'waiting' || r.status === 'running') ? (
                    <a className="flink" href={`/api/flow/approve/${encodeURIComponent(r.approvalToken)}`} target="_blank" rel="noopener">
                      承認ページを開く
                    </a>
                  ) : null}
                  {r.deniedCount ? <div className="fmeta">{`許可されていない操作を ${r.deniedCount} 件断りました`}</div> : null}
                  {r.error ? <div className="ferr">{r.error}</div> : null}
                </li>
              );
            })}
          </ul>
        ) : null}
      </section>
    </>
  );
}

function CopyButton({ label, text }: { label: string; text: string }) {
  const [shown, setShown] = useState(label);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <button
      type="button"
      className="dbtn fcopy"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setShown('コピーしました');
        } catch {
          setShown('コピーできませんでした');
        }
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setShown(label), 1500);
      }}
    >
      {shown}
    </button>
  );
}

/** 工程の Webhook の URL（コピー）と、セッションのスキルに書いておく一文（コピー） */
function WebhookBox({ name, url }: { name: string; url: string }) {
  const line = `作業がすべて終わったら、最後に次のコマンドで結果を知らせてください。\ncurl -X POST '${url}' -H 'content-type: text/plain' --data-binary '<結果の要約>'`;
  return (
    <details className="fhook">
      <summary>この工程の Webhook</summary>
      <p className="fnote">{`「${name}」の作業が終わったときにこの URL に POST すると、次の工程へ進みます（本文が結果として次に渡ります）。同じ Wi-Fi の中から届きます。`}</p>
      <code className="fpath">{url}</code>
      <div className="factions">
        <CopyButton label="URL をコピー" text={url} />
        <CopyButton label="スキルに書く一文をコピー" text={line} />
      </div>
    </details>
  );
}
