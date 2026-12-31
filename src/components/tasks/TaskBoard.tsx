import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useApp } from '@/app/AppContext';
import { crewIdOf } from '@/app/ids';
import { useToday } from '@/app/useToday';
import { ColumnHandle } from '@/components/tasks/ColumnHandle';
import { COLUMNS, fitColumns, loadColumns, saveColumns, type Column } from '@/app/taskColumns';
import { keepTaskPlace, loadTaskScale, saveTaskScale, taskPlace, type TaskScale } from '@/app/taskView';
import { useTextSize } from '@/app/textSize';
import { textScale } from '@/domain/textSize';
import { TicketSyncBar } from '@/components/tasks/TicketSyncBar';
import { StatusPicker } from '@/components/tasks/StatusPicker';
import { KindIcon } from '@/components/KindIcon';
import { useSessionSwitch, type SwitchItem } from '@/components/useSessionSwitch';
import { useTaskDrag, type Drop, type Grab } from '@/components/tasks/useTaskDrag';
import { boardGroups, boardRows, dayInfo, dueLabel, dueOf, monthStart, shownTasks, spanLabel, spanOf, TASK_KIND_LOOK, TASK_STATUS_LOOK, ticketStatuses, toDay, toIso, type BoardGroup, type DayInfo, type Span } from '@/domain/taskPlan';
import { taskAction } from '@/domain/taskWork';
import { ticketFamily } from '@/domain/ticketFamily';
import type { EpicProgress, Task, TaskInput, TicketLevel, TicketParent } from '@/domain/types';

/** 1日の幅（px）。月は日付だけ、週は曜日も出す */
const DAY_W: Record<TaskScale, number> = { week: 64, month: 26 };
/** これより細いバーは、中に期間を書かない（標準の文字のとき） */
const SPAN_W = 84;
/** 今日の前後に並べる日数。タスクがあれば LIMIT まで広げる */
const BEFORE = 60;
const AFTER = 180;
const LIMIT = 1100;
const WEEKDAYS = '日月火水木金土';

/**
 * タスクのタイムライン（Jira の Planyway のような画面）。1行に1タスク。左にタスク名・ステータスごとのボタン・削除、右に期間のバーを置く。
 * Jira のチケットは、Planyway のサブグループのように、エピックを左の欄に出し、その中にタスクとサブタスクを並べる。
 * バーは運ぶと日程が、端をつまむと期間が変わる。日程の無いタスクは、行を押す・引くと日程が付く。完了したタスクは出さない
 * control + ] / [ でタスクを選んで、そのセッションを開ける（useSessionSwitch）
 */
export function TaskBoard() {
  const { state, dispatch, actions } = useApp();
  const { sessions, tasks, hiddenStatuses: hiddenNames, selectedAgentId: selected } = state;
  const today = useToday();
  const [scale, setScale] = useState(loadTaskScale);
  useEffect(() => saveTaskScale(scale), [scale]);
  const [failed, setFailed] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const dayW = DAY_W[scale];
  const spanW = SPAN_W * textScale(useTextSize());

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
  // 左に貼り付くタスクの欄と、その左のエピックの欄（チケットがあるときだけ）。幅は境目のドラッグで変わる
  const hasEpic = all.some((t) => t.ticket);
  const [columns, setColumns] = useState(loadColumns);
  useEffect(() => saveColumns(columns), [columns]);
  const [frame, setFrame] = useState({ width: 0, height: 0 });
  const loaded = !!tasks;
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!loaded || !el) return;
    const measure = () => setFrame({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [loaded]);
  const { epic: epicW, task: taskW } = fitColumns(columns, frame.width, hasEpic);
  const labelW = epicW + taskW;
  // 入りきらない幅は覚えない（戻すときに、動かし始めが遅れないように）
  const resize = (column: Column, width: number) => setColumns({ ...columns, [column]: fitColumns({ ...columns, [column]: width }, frame.width, hasEpic)[column] });
  const handle = (column: Column, label: string, width: number, left: number) => (
    <ColumnHandle label={label} left={left} height={frame.height} width={width} onChange={(w) => resize(column, w)} onReset={() => resize(column, COLUMNS[column])} />
  );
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

  // 左端に見えている日を覚えておき、倍率や並べる範囲が変わっても、タブを替えて戻っても、同じ日を見せる
  const place = useRef(taskPlace(today));
  useLayoutEffect(() => {
    if (loaded && scrollRef.current) scrollRef.current.scrollLeft = (place.current.left - origin) * dayW;
  }, [origin, dayW, loaded]);
  const keep = useRef((_el: HTMLElement) => {});
  keep.current = (el) => {
    place.current = { left: origin + el.scrollLeft / dayW, top: el.scrollTop, today };
    keepTaskPlace(place.current);
  };
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!loaded || !el) return;
    el.scrollTop = place.current.top;
    // onScroll は遅れて届くので、タブを替えて一覧が消える前に、いまのところを読んでおく
    return () => keep.current(el);
  }, [loaded]);
  const page = (dir: 1 | -1) => {
    const el = scrollRef.current;
    if (el) el.scrollBy({ left: dir * Math.max(dayW, Math.floor((el.clientWidth - labelW) / dayW - 1) * dayW), behavior: 'smooth' });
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
    labelWidth: labelW,
    dayAt: (x) => origin + Math.floor((x - (gridRef.current?.getBoundingClientRect().left ?? 0) - labelW) / dayW),
    onClick: (grab: Grab, day: number) => (grab.kind === 'draw' ? setSpan(grab.taskId, { start: day, end: day }) : openTask(grab.taskId)),
    onDrop: ({ grab, span }: Drop) => setSpan(grab.taskId, span),
  });

  const rows = boardRows(shownTasks(all, hiddenNames), all);
  const jiraStatuses = ticketStatuses(all);
  /** 絞り込みで隠れている数（完了は数えない） */
  const hiddenCount = all.filter((t) => t.status !== 'done').length;
  const groups = boardGroups(rows);
  const { colors } = ticketFamily(all);

  // ---------- control + ] / [ ----------
  // 見えている行を選べる（エピックは、タスクのまとめなので飛ばす）。まだ始まっていないものは、開く代わりに始め方を知らせる
  const jumps: (SwitchItem & { taskId: string })[] = [];
  for (const { task: t } of rows) {
    if (!t || t.ticket?.level === 'epic') continue;
    const session = sessions.find((s) => s.id === t.sessionId);
    const agentId = crewIdOf({ task: t, session });
    // 同じセッションのタスクがいくつもあれば、上の1つだけ
    if (jumps.some((j) => j.agentId === agentId)) continue;
    const start = taskAction(t, session);
    jumps.push({ agentId, session, taskId: t.id, hint: `「${t.title}」はまだセッションが始まっていません${start?.run === 'start' ? `。「${start.label}」を押すと始まります` : ''}` });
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

  /** 階層の深さの分だけ、左の欄の中身を右へずらす */
  const labelStyle = (depth: number) => (depth ? ({ '--depth': depth } as CSSProperties) : undefined);
  /** エピックのしるし。サブタスクは、字下げと線でわかるので付けない */
  const levelTag = (level: TicketLevel) => (level === 'epic' ? <span className="tklevel">エピック</span> : null);

  /** 一覧に無い親の見出し（ほかの人の担当・完了・隠している）。Jira で開くだけ */
  const heading = (p: TicketParent, depth: number) => (
    <div className="tkrow tkparent" key={`parent:${p.key}`}>
      <div className="tklabel" style={labelStyle(depth)}>
        <div className="tkline">
          {levelTag(p.level)}
          <a className="tkkey" href={p.url} target="_blank" rel="noopener noreferrer" title="Jira で開く">
            {p.key}
          </a>
          <span className="tkjst" title={p.title}>{p.title}</span>
        </div>
      </div>
      <div className="tkcells" />
    </div>
  );

  /** 1行目の、ステータスの丸・名前・期日・削除。エピックの期日は、下の epicSummary に出す */
  const nameLine = (t: Task) => {
    const due = t.ticket?.level === 'epic' ? null : dueOf(t, today);
    return (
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
        {due ? <span className="tkdue">{dueLabel(t, today)}</span> : null}
        <button type="button" className="tkdel" aria-label={`「${t.title}」を削除`} title="削除" onClick={() => void remove(t.id)}>
          ×
        </button>
      </div>
    );
  };

  /** 2行目の、番号・種別・ボタンなど */
  const infoLine = (t: Task, tag: ReactNode = null) => {
    const session = sessions.find((s) => s.id === t.sessionId);
    const action = taskAction(t, session);
    const look = TASK_KIND_LOOK[t.kind];
    // 担当の Claude がいれば、アイコンがその色になる（名前はタスク名と同じなので出さない）
    const kindName = `${look.sessionLabel}${session ? '（担当の Claude あり）' : ''}`;
    return (
      <div className="tkline">
        {tag}
        {t.ticket ? (
          <a className="tkkey" href={t.ticket.url} target="_blank" rel="noopener noreferrer" title="Jira で開く">
            {t.ticket.key}
          </a>
        ) : null}
        <span className="tkkind" title={kindName}>
          <KindIcon kind={look.session} color={session?.color ?? 'var(--sub)'} label={kindName} />
        </span>
        {/* チケットの参照URLは Jira のページで、番号のリンクと同じなので出さない */}
        {t.refUrl && !t.ticket ? (
          <a className="tkref" href={t.refUrl} target="_blank" rel="noopener noreferrer" title={`参照URLを開く\n${t.refUrl}`}>
            <svg className="slkind" viewBox="0 0 24 24" role="img" aria-label={`「${t.title}」の参照URLを開く`}>
              <path d="M10 14a5 5 0 0 0 7.1 0l3-3A5 5 0 0 0 13 3.9l-1.2 1.2M14 10a5 5 0 0 0-7.1 0l-3 3A5 5 0 0 0 11 20.1l1.2-1.2" />
            </svg>
          </a>
        ) : null}
        {action ? (
          <button type="button" className="tkact" onClick={() => void act(t)}>
            {action.label}
          </button>
        ) : null}
        {t.ticket ? <span className="tkjst" title={`Jira のステータス：${t.ticket.statusName}`}>{t.ticket.statusName}</span> : null}
        {t.minutes ? <span className="tkmin">{t.minutes}分</span> : null}
      </div>
    );
  };

  /** 期間のバーを置くところ */
  const cells = (t: Task) => {
    const span = spanOf(t);
    const seen = inReach(span) ? span : null;
    const due = dueOf(t, today);
    const dueText = dueLabel(t, today);
    const ghost = drop?.grab.taskId === t.id ? drop.span : null;
    const at = (s: Span) => ({ left: x(s.start) + 2, width: (s.end - s.start + 1) * dayW - 4 });
    return (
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
            {at(seen).width >= spanW ? <span className="tkspan">{spanLabel(seen.start, seen.end)}</span> : null}
            <i className="tkedge r" onPointerDown={(e) => begin(e, { kind: 'end', taskId: t.id, span: seen })} />
          </div>
        ) : null}
        {ghost ? (
          <div className="tkghost" style={at(ghost)}>
            <span className="tkghostd">{spanLabel(ghost.start, ghost.end)}</span>
          </div>
        ) : null}
      </div>
    );
  };

  const row = (t: Task, depth: number) => (
    <div className={picked === t.id ? 'tkrow sel' : 'tkrow'} key={t.id} data-status={t.status} data-due={dueOf(t, today) ?? undefined} style={{ '--c': TASK_STATUS_LOOK[t.status].color } as CSSProperties}>
      <div className="tklabel" style={labelStyle(depth)}>
        {nameLine(t)}
        {infoLine(t, t.ticket ? levelTag(t.ticket.level) : null)}
      </div>
      {cells(t)}
    </div>
  );

  /** エピックの期日と、下にあるタスク・サブタスクの完了数 */
  const epicSummary = (deadline: Pick<Task, 'status' | 'endDate'>, progress: EpicProgress | undefined) => {
    const day = deadline.endDate ? toDay(deadline.endDate) : null;
    const late = dueLabel(deadline, today);
    const { tasks: a, subtasks: b } = progress ?? { tasks: { done: 0, total: 0 }, subtasks: { done: 0, total: 0 } };
    const [done, total] = [a.done + b.done, a.total + b.total];
    return (
      <div className="tkepicsum">
        <span className="tkepicdue" title={day === null ? undefined : `期日 ${dayInfo(day).year}/${spanLabel(day, day)}`}>{day === null ? '期日なし' : `期日 ${spanLabel(day, day)}`}</span>
        {late ? <span className="tkdue">{late}</span> : null}
        {progress ? (
          <span className="tkepicdone" title={`タスク ${a.done}/${a.total}・サブタスク ${b.done}/${b.total} が完了（ほかの人の担当も含む）`}>
            {total ? <><b>{done}/{total}</b> 完了</> : 'タスクなし'}
          </span>
        ) : null}
        {total ? <i className="tkepicbar" style={{ '--p': `${(done / total) * 100}%` } as CSSProperties} /> : null}
      </div>
    );
  };

  /** 左のエピックの欄。自分の担当なら操作でき、そうでなければ Jira へのリンクだけ */
  const epicCell = ({ epic, label }: BoardGroup) => {
    if (!epic) return <div className="tkepic none"><div className="tkepicin"><span className="tkcut">{label}</span></div></div>;
    const { task: t, parent: p } = epic;
    if (t)
      return (
        <div className="tkepic" data-status={t.status} data-due={dueOf(t, today) ?? undefined}>
          <div className="tkepicin">
            {levelTag('epic')}
            {nameLine(t)}
            {infoLine(t)}
            {t.ticket?.loaded ? epicSummary(t, t.ticket.epic) : null}
          </div>
        </div>
      );
    const deadline = { status: p.status, endDate: p.epic?.dueDate ?? null };
    return (
      <div className="tkepic" data-due={dueOf(deadline, today) ?? undefined}>
        <div className="tkepicin">
          {levelTag('epic')}
          <span className="tkepicname" title={`${p.title}（自分の担当ではありません）`}>{p.title}</span>
          <a className="tkkey" href={p.url} target="_blank" rel="noopener noreferrer" title="Jira で開く">
            {p.key}
          </a>
          {p.epic ? epicSummary(deadline, p.epic) : null}
        </div>
      </div>
    );
  };

  /** エピックそのものの期間（細い行） */
  const epicRow = (t: Task) => (
    <div className="tkrow tkepicrow" key={t.id} data-status={t.status} data-due={dueOf(t, today) ?? undefined} style={{ '--c': TASK_STATUS_LOOK[t.status].color } as CSSProperties}>
      <div className="tklabel">
        <span className="tkcut">{t.startDate ? 'エピックの期間' : 'エピックの期間（未設定）'}</span>
      </div>
      {cells(t)}
    </div>
  );

  const group = (g: BoardGroup) => (
    <div className="tkgroup" key={g.key} style={{ '--ec': colors.get(g.key) ?? 'var(--line)' } as CSSProperties}>
      {hasEpic ? epicCell(g) : null}
      <div className="tkrows">
        {g.epic?.task ? epicRow(g.epic.task) : null}
        {g.rows.map((r) => (r.task ? row(r.task, r.depth) : heading(r.parent, r.depth)))}
      </div>
    </div>
  );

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
      {jiraStatuses.length ? (
        <fieldset className="tkfilter" aria-label="表示する Jira のステータス">
          <span className="tkfilterl">Jira</span>
          {jiraStatuses.map(({ name, status, count }) => {
            const off = hiddenNames.includes(name);
            return (
              <button
                key={name}
                type="button"
                className="tkpill"
                aria-pressed={!off}
                title={off ? '押すと表示' : '押すと隠す'}
                style={{ '--sc': TASK_STATUS_LOOK[status].color } as CSSProperties}
                onClick={() => dispatch({ type: 'tasks/hide-statuses', names: off ? hiddenNames.filter((n) => n !== name) : [...hiddenNames, name] })}
              >
                <i className="tkdot" />
                {name} <span className="tkcount">{count}</span>
              </button>
            );
          })}
        </fieldset>
      ) : null}
      <div
        className={drop ? 'tkscroll dragging' : 'tkscroll'}
        ref={scrollRef}
        onScroll={(e) => {
          keep.current(e.currentTarget);
        }}
      >
        <div
          className="tkgrid"
          ref={gridRef}
          style={{ width: labelW + days.length * dayW, '--day': `${dayW}px`, '--label': `${labelW}px`, '--epic': `${epicW}px`, '--sun': `${((7 - days[0].weekday) % 7) * dayW}px` } as CSSProperties}
        >
          <div className="tkhead">
            <div className="tkcorner">
              {hasEpic ? <span className="tkcornere">エピック</span> : null}
              <span className="tkcut">タスク</span>
              {hasEpic ? handle('epic', 'エピック', epicW, epicW) : null}
              {handle('task', 'タスク', taskW, labelW)}
            </div>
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
          <i className="tktoday" style={{ left: labelW + x(today), width: dayW }} />
          {groups.map(group)}
          {rows.length ? null : (
            <div className="tknone">
              {hiddenCount ? (
                <>
                  <b>表示するタスクはありません</b>
                  隠しているチケットが{hiddenCount}件あります。上の Jira のステータスを押すと表示します。
                </>
              ) : (
                <>
                  <b>タスクはありません</b>
                  「＋ タスクを追加」から作れます。
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
