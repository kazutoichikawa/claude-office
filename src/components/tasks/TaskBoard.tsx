import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useApp } from '@/app/AppContext';
import { agentIdOf } from '@/app/ids';
import { useToday } from '@/app/useToday';
import { TicketSyncBar } from '@/components/tasks/TicketSyncBar';
import { StatusPicker } from '@/components/tasks/StatusPicker';
import { useSessionSwitch, type SwitchItem } from '@/components/useSessionSwitch';
import { useTaskDrag, type Drop, type Grab } from '@/components/tasks/useTaskDrag';
import { dayInfo, dueLabel, dueOf, monthStart, spanLabel, spanOf, TASK_KIND_LOOK, TASK_STATUS_LOOK, TASK_STATUSES, toIso, type DayInfo, type Span } from '@/domain/taskPlan';
import { taskAction } from '@/domain/taskWork';
import type { Task, TaskInput, TaskStatus } from '@/domain/types';

const LABEL_W = 232;
const HEAD_H = 46;
/** 1日の幅（px）。月は日付だけ、週は曜日も出す */
const DAY_W = { week: 64, month: 26 };
/** これより細いバーは、中に期間を書かない */
const SPAN_W = 84;
/** 今日の前後に並べる日数。タスクがあれば LIMIT まで広げる */
const BEFORE = 60;
const AFTER = 180;
const LIMIT = 1100;
const WEEKDAYS = '日月火水木金土';

/**
 * タスクのタイムライン（Jira の Planyway のような画面）。1行に1タスク。左にタスク名・ステータスごとのボタン・削除、右に期間のバーを置く。
 * バーは運ぶと日程が、端をつまむと期間が変わる。日程の無いタスクは、行を押す・引くと日程が付く。完了したタスクは、はじめは隠しておく
 * control + ] / [ でタスクを選んで、そのセッションを開ける（useSessionSwitch）
 */
export function TaskBoard() {
  const { state, dispatch, actions } = useApp();
  const { sessions, tasks, selectedAgentId: selected } = state;
  const today = useToday();
  const [scale, setScale] = useState<keyof typeof DAY_W>('week');
  const [hidden, setHidden] = useState<TaskStatus[]>(['done']);
  const [failed, setFailed] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const dayW = DAY_W[scale];

  const reload = async () => {
    setFailed(false);
    setFailed(!(await actions.loadTasks()).ok);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: 開いたときに一度だけ読む
  useEffect(() => {
    void reload();
  }, []);

  // ---------- 並べる日の範囲 ----------
  const all = tasks ?? [];
  const inReach = (s: Span | null): s is Span => !!s && s.end >= today - LIMIT && s.start <= today + LIMIT;
  const spans = all.map(spanOf).filter(inReach);
  const origin = monthStart(Math.max(today - LIMIT, Math.min(today - BEFORE, ...spans.map((s) => s.start - 7))));
  const last = Math.min(today + LIMIT, Math.max(today + AFTER, ...spans.map((s) => s.end + 30)));
  const { days, months } = useMemo(() => {
    const list = Array.from({ length: last - origin + 1 }, (_, i) => dayInfo(origin + i));
    const groups: { first: DayInfo; count: number }[] = [];
    for (const d of list) {
      if (d.date === 1 || !groups.length) groups.push({ first: d, count: 0 });
      groups[groups.length - 1].count++;
    }
    return { days: list, months: groups };
  }, [origin, last]);

  // 左端に見えている日を覚えておき、倍率や並べる範囲が変わっても同じ日を見せる
  const leftDay = useRef(today - 1);
  useLayoutEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollLeft = (leftDay.current - origin) * dayW;
  }, [origin, dayW]);
  const page = (dir: 1 | -1) => {
    const el = scrollRef.current;
    if (el) el.scrollBy({ left: dir * Math.max(dayW, Math.floor((el.clientWidth - LABEL_W) / dayW - 1) * dayW), behavior: 'smooth' });
  };
  const goToday = () => scrollRef.current?.scrollTo({ left: (today - 1 - origin) * dayW, behavior: 'smooth' });

  // ---------- 操作 ----------
  const patch = async (taskId: string, change: Partial<TaskInput>) => {
    const res = await actions.updateTask(taskId, change);
    if (!res.ok) actions.toast(res.error);
    else if (change.status === 'done') actions.toast(`「${all.find((t) => t.id === taskId)?.title ?? ''}」が完了しました`);
  };
  const openTask = (taskId: string) => dispatch({ type: 'dialog/open', dialog: { kind: 'taskForm', taskId } });
  const setSpan = (taskId: string, s: Span) => {
    const before = all.find((t) => t.id === taskId);
    const change = { startDate: toIso(s.start), endDate: toIso(s.end) };
    if (before && (before.startDate !== change.startDate || before.endDate !== change.endDate)) void patch(taskId, change);
  };
  const act = async (t: Task) => {
    const res = await actions.runTask(t.id);
    if (!res.ok) actions.toast(res.error);
  };

  const { drop, begin } = useTaskDrag({
    scroller: scrollRef,
    labelWidth: LABEL_W,
    dayAt: (x) => origin + Math.floor((x - (gridRef.current?.getBoundingClientRect().left ?? 0) - LABEL_W) / dayW),
    onClick: (grab: Grab, day: number) => (grab.kind === 'draw' ? setSpan(grab.taskId, { start: day, end: day }) : openTask(grab.taskId)),
    onDrop: ({ grab, span }: Drop) => setSpan(grab.taskId, span),
  });

  // 始まりの早い順。日程の無いものは下
  const shown = all
    .filter((t) => !hidden.includes(t.status))
    .sort((a, b) => (spanOf(a)?.start ?? Infinity) - (spanOf(b)?.start ?? Infinity) || 0);

  // ---------- control + ] / [ ----------
  // 見えている行は、どれも選べる。まだ始まっていないものは、開く代わりに始め方を知らせる
  const jumps: (SwitchItem & { taskId: string })[] = [];
  for (const t of shown) {
    const session = sessions.find((s) => s.id === t.sessionId);
    const agentId = session ? agentIdOf(session.id) : `task:${t.id}`;
    // 同じセッションのタスクがいくつもあれば、上の1つだけ
    if (jumps.some((j) => j.agentId === agentId)) continue;
    const start = taskAction(t, session);
    jumps.push({ agentId, session, taskId: t.id, hint: `「${t.title}」はまだセッションが始まっていません${start ? `。「${start.label}」を押すと始まります` : ''}` });
  }
  useSessionSwitch(jumps, true);
  const picked = selected ? jumps.find((j) => j.agentId === selected)?.taskId : undefined;
  // 選んでいる行がはみ出していたら見えるところへ
  useEffect(() => {
    if (picked) scrollRef.current?.querySelector('.tkrow.sel .tklabel')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [picked]);

  /** 消すと下の行が上がってくるので、続けて押してしまった分で次のタスクまで消さない */
  const deletedAt = useRef(-Infinity);
  const remove = async (taskId: string) => {
    // チケットは Jira から消えて元に戻せないので、必ず確かめる
    if (all.find((t) => t.id === taskId)?.ticket) return dispatch({ type: 'dialog/open', dialog: { kind: 'deleteTask', taskId } });
    const now = performance.now();
    if (now - deletedAt.current < 500) return;
    deletedAt.current = now;
    const res = await actions.deleteTask(taskId);
    if (!res.ok) actions.toast(res.error);
  };

  if (!tasks)
    return (
      <div className="tkempty">
        {failed ? (
          <>
            <p>タスクを読み込めませんでした。データベースの更新（npm run db:migrate）がまだかもしれません。</p>
            <button type="button" className="dbtn" onClick={() => void reload()}>
              読み込み直す
            </button>
          </>
        ) : (
          <p>読み込んでいます…</p>
        )}
      </div>
    );

  const x = (day: number) => (day - origin) * dayW;

  const row = (t: Task) => {
    const span = spanOf(t);
    const seen = inReach(span) ? span : null;
    const session = sessions.find((s) => s.id === t.sessionId);
    const action = taskAction(t, session);
    const due = dueOf(t, today);
    const dueText = dueLabel(t, today);
    const ghost = drop?.grab.taskId === t.id ? drop.span : null;
    const at = (s: Span) => ({ left: x(s.start) + 2, width: (s.end - s.start + 1) * dayW - 4 });
    return (
      <div className={picked === t.id ? 'tkrow sel' : 'tkrow'} key={t.id} data-status={t.status} data-due={due ?? undefined} style={{ '--c': TASK_STATUS_LOOK[t.status].color } as CSSProperties}>
        <div className="tklabel">
          <div className="tkline">
            {t.ticket ? (
              <button
                type="button"
                className="tkst tkstb"
                data-status={t.status}
                style={{ '--sc': TASK_STATUS_LOOK[t.status].color } as CSSProperties}
                aria-label={`「${t.title}」のステータス`}
                title={`${t.ticket.statusName}（押すと変更）`}
                disabled={!t.ticket.loaded}
                onClick={() => dispatch({ type: 'dialog/open', dialog: { kind: 'moveTicket', taskId: t.id } })}
              />
            ) : (
              <StatusPicker status={t.status} title={t.title} onChange={(status) => void patch(t.id, { status })} />
            )}
            <button type="button" className="tkname" title={t.title} onClick={() => openTask(t.id)}>
              {t.title}
            </button>
            {due ? <span className="tkdue">{dueText}</span> : null}
            <button type="button" className="tkdel" aria-label={`「${t.title}」を削除`} title="削除" onClick={() => void remove(t.id)}>
              ×
            </button>
          </div>
          <div className="tkline">
            {t.ticket ? (
              <a className="tkkey" href={t.ticket.url} target="_blank" rel="noopener noreferrer" title="Jira で開く">
                {t.ticket.key}
              </a>
            ) : null}
            <span className="tkkind">{TASK_KIND_LOOK[t.kind].label}</span>
            {action ? (
              <button type="button" className="tkact" onClick={() => void act(t)}>
                {action.label}
              </button>
            ) : null}
            {session ? (
              <span className="tkwho" title={`担当：${session.title}`}>
                <i className="tkwhoc" style={{ background: session.color }} />
                {t.ticket ? null : <span className="tkwhon">{session.title}</span>}
              </span>
            ) : null}
            {t.ticket ? <span className="tkjst" title={`Jira のステータス：${t.ticket.statusName}`}>{t.ticket.statusName}</span> : null}
            {t.minutes ? <span className="tkmin">{t.minutes}分</span> : null}
          </div>
        </div>
        <div className={span ? 'tkcells' : 'tkcells free'} title={span || t.ticket?.loaded === false ? undefined : '押すか引くと、日程が付きます'} onPointerDown={span || t.ticket?.loaded === false ? undefined : (e) => begin(e, { kind: 'draw', taskId: t.id })}>
          {seen ? (
            // 運ぶのはマウスだけ。キーボードでは、左のタスク名から開いて日付を変える
            <div
              className={`tkbar${due ? ` ${due}` : ''}${ghost ? ' ghosted' : ''}`}
              style={at(seen)}
              title={`${t.title}\n${spanLabel(seen.start, seen.end)}・${TASK_STATUS_LOOK[t.status].label}${due ? `・${dueText}` : ''}`}
              onPointerDown={(e) => begin(e, { kind: 'move', taskId: t.id, span: seen })}
            >
              <i className="tkedge l" onPointerDown={(e) => begin(e, { kind: 'start', taskId: t.id, span: seen })} />
              {at(seen).width >= SPAN_W ? <span className="tkspan">{spanLabel(seen.start, seen.end)}</span> : null}
              <i className="tkedge r" onPointerDown={(e) => begin(e, { kind: 'end', taskId: t.id, span: seen })} />
            </div>
          ) : null}
          {ghost ? (
            <div className="tkghost" style={at(ghost)}>
              <span className="tkghostd">{spanLabel(ghost.start, ghost.end)}</span>
            </div>
          ) : null}
        </div>
      </div>
    );
  };

  return (
    <div className="tkboard">
      <div className="tkbar1">
        <div className="tkseg">
          <button type="button" aria-label="前へ" onClick={() => page(-1)}>
            ‹
          </button>
          <button type="button" onClick={goToday}>
            今日
          </button>
          <button type="button" aria-label="次へ" onClick={() => page(1)}>
            ›
          </button>
        </div>
        <fieldset className="tkseg" aria-label="表示する期間">
          {([['week', '週'], ['month', '月']] as const).map(([v, text]) => (
            <button key={v} type="button" aria-pressed={v === scale} onClick={() => setScale(v)}>
              {text}
            </button>
          ))}
        </fieldset>
        <TicketSyncBar />
      </div>
      <fieldset className="tkfilter" aria-label="表示するステータス">
        {TASK_STATUSES.map((s) => (
          <button
            key={s}
            type="button"
            className="tkpill"
            aria-pressed={!hidden.includes(s)}
            title={hidden.includes(s) ? '押すと表示' : '押すと隠す'}
            style={{ '--sc': TASK_STATUS_LOOK[s].color } as CSSProperties}
            onClick={() => setHidden(hidden.includes(s) ? hidden.filter((h) => h !== s) : [...hidden, s])}
          >
            <i className="tkdot" />
            {TASK_STATUS_LOOK[s].label} <span className="tkcount">{tasks.filter((t) => t.status === s).length}</span>
          </button>
        ))}
      </fieldset>
      <div
        className={drop ? 'tkscroll dragging' : 'tkscroll'}
        ref={scrollRef}
        onScroll={(e) => {
          leftDay.current = origin + e.currentTarget.scrollLeft / dayW;
        }}
      >
        <div
          className="tkgrid"
          ref={gridRef}
          style={{ width: LABEL_W + days.length * dayW, '--day': `${dayW}px`, '--label': `${LABEL_W}px`, '--sun': `${((7 - days[0].weekday) % 7) * dayW}px` } as CSSProperties}
        >
          <div className="tkhead" style={{ height: HEAD_H }}>
            <div className="tkcorner">タスク</div>
            <div className="tkmonths">
              {months.map((m) => (
                <div key={m.first.day} style={{ width: m.count * dayW }}>
                  <span className="tkmonth">{`${m.first.year}年${m.first.month}月`}</span>
                </div>
              ))}
            </div>
            <div className="tkdays">
              {days.map((d) => (
                <div key={d.day} className={`${d.weekday === 0 ? 'sun' : d.weekday === 6 ? 'sat' : ''}${d.day === today ? ' today' : ''}`}>
                  <span className="tkdate">{d.date}</span>
                  {scale === 'week' ? WEEKDAYS[d.weekday] : null}
                </div>
              ))}
            </div>
          </div>
          <i className="tktoday" style={{ left: LABEL_W + x(today), width: dayW }} />
          {shown.map(row)}
          {shown.length ? null : (
            <div className="tknone">
              {tasks.length ? (
                <>
                  <b>表示するタスクはありません</b>
                  隠しているタスクが{tasks.length}件あります。上のステータスを押すと表示します。
                </>
              ) : (
                <>
                  <b>タスクはまだありません</b>
                  「＋ タスクを追加」から作れます。
                </>
              )}
            </div>
          )}
        </div>
      </div>
      {jumps.length ? (
        <p className="slhint tkhint">
          <kbd>control</kbd> を押したまま <kbd>]</kbd> で下、<kbd>[</kbd> で上のタスクを選び、離すとセッションを開く
        </p>
      ) : null}
    </div>
  );
}
