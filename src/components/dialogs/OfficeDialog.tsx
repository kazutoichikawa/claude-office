import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useApp, useWorld } from '@/app/AppContext';
import { agentIdOf } from '@/app/ids';
import type { DialogState, ReturnTarget } from '@/app/store';
import type { ZoneLayout } from '@/game/world/officeLayout';
import { CLAUDE_PROJECTS_URL, toClaudeDesktopUrl } from '@/domain/rules';
import { Modal } from '@/components/dialogs/Modal';
import type { AgentInfo, Nav } from '@/components/dialogs/parts';
import { CreateDepartment, DeleteDepartment, ProjectForm } from '@/components/dialogs/office/DepartmentScreens';
import { AgentMenu, AssignDepartment, ClaudeCodePicker, DeleteSession, RenameAgent, SessionUrl } from '@/components/dialogs/office/AgentScreens';
import { AddSession, CodeWaiting, NewChatUrl } from '@/components/dialogs/office/AddSessionScreens';

type OfficeKind =
  | 'createDepartment'
  | 'departmentProject'
  | 'projectForm'
  | 'deleteDepartment'
  | 'agentMenu'
  | 'renameAgent'
  | 'deleteSession'
  | 'assignDepartment'
  | 'claudeCodePicker'
  | 'addSession'
  | 'codeWaiting'
  | 'newChatUrl'
  | 'sessionUrl';
type OfficeDialogState = Extract<DialogState, { kind: OfficeKind }>;

const OFFICE_KINDS = new Set<string>([
  'createDepartment',
  'departmentProject',
  'projectForm',
  'deleteDepartment',
  'agentMenu',
  'renameAgent',
  'deleteSession',
  'assignDepartment',
  'claudeCodePicker',
  'addSession',
  'codeWaiting',
  'newChatUrl',
  'sessionUrl',
]);
const isOffice = (d: DialogState | null): d is OfficeDialogState => !!d && OFFICE_KINDS.has(d.kind);


/** 画面の種類と対象（部署・Claude）。これが変わったら別の画面に入ったとみなす */
function screenKey(d: OfficeDialogState): string {
  return `${d.kind}:${'agentId' in d && d.agentId ? d.agentId : 'zoneId' in d ? d.zoneId : ''}`;
}

/**
 * オフィスのメニューのモーダル（部署・Claude のメニュー）。dialog の種類ごとに画面を出し分ける。
 *
 * 部署のモーダル（DepartmentDialog）から
 * - Claude のプロジェクト：部署の Claude プロジェクトを Claude Desktop で開く（未紐づけなら作成して URL を貼る）
 * - ＋ セッションを追加 → 種類を選んで Claude を1人追加し、Claude Desktop で始める
 * - 部署を削除 → 確認してから、座っている Claude ごと部署を削除
 *
 * Claude（画面のアバター / 部署のモーダルの Claude の一覧）
 * - セッションを削除 → 確認してから削除（Claude Desktop 側は開くので手動で削除）
 * - 作業を確認する → その Claude の chat/cowork セッションを Claude Desktop で開く。
 *   未紐づけなら部署のプロジェクトを開き、そこで始めたセッションの URL を貼って紐づける
 *   （部署のプロジェクトも未紐づけなら、先にプロジェクトを紐づける）
 */
export function OfficeDialog() {
  const { state, dispatch, actions, scene } = useApp();
  const { sessions, returnTo } = state;
  const dialog = isOffice(state.dialog) ? state.dialog : null;

  const { zones } = useWorld();
  const zoneOf = (zoneId: string): ZoneLayout | undefined => zones.find((z) => z.dept.id === zoneId);
  const agentOf = (agentId: string): AgentInfo | undefined => {
    const session = sessions.find((s) => agentIdOf(s.id) === agentId);
    if (session) return { id: agentId, name: session.title, zoneId: session.departmentId, session };
    // セッションの無い Claude（フロアにだけいる）
    const a = scene?.agents.get(agentId);
    return a && !a.sessionId ? { id: agentId, name: a.name, zoneId: a.zoneId } : undefined;
  };

  const nav = useMemo<Nav>(
    () => ({
      close: () => dispatch({ type: 'dialog/close' }),
      go: (d) => dispatch({ type: 'dialog/open', dialog: d }),
    }),
    [dispatch],
  );

  // ---------- 対象（部署・Claude） ----------
  const agent = dialog && 'agentId' in dialog && dialog.agentId ? agentOf(dialog.agentId) : undefined;
  const zone = dialog
    ? 'zoneId' in dialog
      ? zoneOf(dialog.zoneId)
      : agent?.zoneId
        ? zoneOf(agent.zoneId)
        : undefined
    : undefined;
  /** 対象が（別の画面などで）消えた */
  const missing =
    !!dialog &&
    dialog.kind !== 'createDepartment' &&
    // 未配属の Claude には部署が無い
    ((!zone && agent?.zoneId !== null) || ('agentId' in dialog && !!dialog.agentId && !agent));

  // ---------- 画面に入ったとき ----------
  const key = dialog ? screenKey(dialog) : null;
  /** 入った画面と、そのとき画面を出さずに直接プロジェクトを開くか */
  const entry = useRef<{ key: string | null; redirect: boolean; done: boolean }>({ key: null, redirect: false, done: false });
  if (entry.current.key !== key) {
    entry.current = { key, redirect: dialog?.kind === 'departmentProject' && !!zone?.dept.claudeProjectUrl, done: false };
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: 画面に入ったとき（key が変わったとき）だけ動かす
  useEffect(() => {
    const e = entry.current;
    if (!dialog || !zone || missing || e.done) return;
    e.done = true;
    switch (dialog.kind) {
      case 'departmentProject':
        // 紐づいたプロジェクトがあれば開くだけ。無ければプロジェクト一覧を開いて URL を貼ってもらう
        if (e.redirect && zone.dept.claudeProjectUrl) {
          actions.openUrl(toClaudeDesktopUrl(zone.dept.claudeProjectUrl));
          nav.close();
        } else actions.openUrl(CLAUDE_PROJECTS_URL);
        break;
      case 'projectForm':
        actions.openUrl(CLAUDE_PROJECTS_URL);
        break;
      case 'sessionUrl':
        if (zone.dept.claudeProjectUrl) actions.openUrl(toClaudeDesktopUrl(zone.dept.claudeProjectUrl));
        break;
    }
    // 画面に入ったときだけ（key が変わったとき）
  }, [key, !!zone, missing]);

  // 対象が消えたら閉じる（部署が別の画面で削除された、など）
  useEffect(() => {
    if (missing) nav.close();
  }, [missing, nav]);

  // ---------- 閉じたあとのフォーカスの戻り先 ----------
  /** 開いた元（returnTo と、そのとき開いた画面の種類）。閉じた時点で探すので覚えておく */
  const opener = useRef<{ kind: OfficeKind; returnTo: ReturnTarget | null } | null>(null);
  const prevDialog = useRef<OfficeDialogState | null>(null);
  if (dialog && (!prevDialog.current || opener.current?.returnTo !== returnTo)) {
    opener.current = { kind: dialog.kind, returnTo };
  }
  prevDialog.current = dialog;

  const returnFocus = useCallback((): HTMLElement | null => {
    const o = opener.current;
    if (!o) return null;
    const q = (sel: string) => document.querySelector<HTMLElement>(sel);
    const t = o.returnTo;
    if (t?.agentId) {
      const id = CSS.escape(t.agentId);
      const card = q(`.zagent[data-agent-id="${id}"]`);
      const bubble = q(`.em[data-agent-id="${id}"]`);
      return t.bubble ? (bubble ?? card) : (card ?? bubble);
    }
    if (t?.zoneId) {
      const card = `[data-zone-card="${CSS.escape(t.zoneId)}"]`;
      if (o.kind === 'deleteDepartment') return q(`${card} .zdel`);
      if (o.kind === 'addSession') return q(`${card} [data-role="add-session"]`);
      return q(`${card} [data-role="project"]`);
    }
    if (o.kind === 'createDepartment') return q('.zadd');
    return null;
  }, []);

  const open = !!dialog && !missing && !entry.current.redirect;

  return (
    <Modal open={open} labelledBy="dlg-title" className="dlg" onClose={nav.close} returnFocus={returnFocus}>
      {open && dialog ? (
        <Screen key={key} dialog={dialog} nav={nav} zone={zone} agent={agent} />
      ) : null}
    </Modal>
  );
}

function Screen({ dialog, nav, zone, agent }: { dialog: OfficeDialogState; nav: Nav; zone?: ZoneLayout; agent?: AgentInfo }) {
  if (dialog.kind === 'createDepartment') return <CreateDepartment nav={nav} />;
  if (agent) {
    // 未配属の Claude（zone なし）でも使う画面
    switch (dialog.kind) {
      case 'agentMenu':
        return <AgentMenu nav={nav} zone={zone} agent={agent} />;
      case 'renameAgent':
        return <RenameAgent nav={nav} zone={zone} agent={agent} />;
      case 'deleteSession':
        return <DeleteSession nav={nav} zone={zone} agent={agent} />;
      case 'assignDepartment':
        return <AssignDepartment nav={nav} agent={agent} />;
      case 'newChatUrl':
        return <NewChatUrl nav={nav} zone={zone} agent={agent} sessionKind={dialog.sessionKind} openUrl={dialog.openUrl} />;
    }
  }
  if (!zone) return null;
  switch (dialog.kind) {
    case 'departmentProject':
      return <ProjectForm nav={nav} zone={zone} />;
    case 'projectForm':
      return <ProjectForm nav={nav} zone={zone} agentId={dialog.agentId} />;
    case 'deleteDepartment':
      return <DeleteDepartment nav={nav} zone={zone} />;
    case 'addSession':
      return (
        <AddSession nav={nav} zone={zone} />
      );
  }
  if (!agent) return null;
  switch (dialog.kind) {
    case 'claudeCodePicker':
      return <ClaudeCodePicker nav={nav} zone={zone} agent={agent} />;
    case 'sessionUrl':
      return <SessionUrl nav={nav} zone={zone} agent={agent} />;
    case 'codeWaiting':
      return <CodeWaiting nav={nav} zone={zone} agent={agent} openUrl={dialog.openUrl} />;
  }
}
