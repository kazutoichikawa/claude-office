import { useEffect, useRef } from 'react';
import { useApp } from '@/app/AppContext';
import { useSettingsOpen } from '@/app/page';
import { listenShortcuts } from '@/app/shortcuts';
import { nextSelection } from '@/domain/sessionSwitch';
import { released, type Shortcut } from '@/domain/shortcuts';
import type { Session } from '@/domain/types';

/** 開いてから、オフィスが手前に戻りきるまで。別のデスクトップへ移る時間も入れる（mac/behind.swift の keepFor と moveLimit の合計） */
const KEEP_MS = 5000;

/** 選べるもの1つ。session が無いか、まだ始まっていなければ、開く代わりに hint を出す */
export interface SwitchItem {
  agentId: string;
  session?: Session;
  hint?: string;
}

/**
 * ⌘Tab のように、control を押したまま ] で下へ・[ で上へ選び、control を離すとそのセッションを開く（キーは設定で変えられる）。items は並んでいる順。
 * Mac アプリではオフィスが手前に残るので、続けて選べる。次は、いま開いたセッションの続きから始まる。
 * 選んでいる・開いた Claude（state.selectedAgentId）は、フロアでも枠で囲む（OverlayLayer）。Esc・別のアプリに移ったときは開かずにやめる
 */
export function useSessionSwitch(items: SwitchItem[], active: boolean): void {
  const { state, dispatch, actions } = useApp();
  const settings = useSettingsOpen();
  // キーの受け付けは一度だけ付け、最新の一覧・選択は ref から読む。
  // 続けて押したときに描き直しを待たずに進めるよう、選択は ref にもすぐ書く
  const latest = useRef({ items, actions, busy: false });
  latest.current = { items, actions, busy: settings || !!state.dialog || !!state.departmentId || !!state.bookshelf };
  const picked = useRef<string | null>(null);
  /** 最後に開いたもの（次に選び始めるところ）と、その時刻 */
  const opened = useRef<{ agentId: string; at: number } | null>(null);

  useEffect(() => {
    if (!active) return;
    const select = (agentId: string | null) => {
      picked.current = agentId;
      dispatch({ type: 'agent/select', agentId });
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && (picked.current || opened.current) && !latest.current.busy) {
        e.preventDefault();
        opened.current = null;
        return select(null);
      }
    };
    /** 押したままにしているキー。離したら開く */
    let holding: Shortcut | null = null;
    const onKeyUp = (e: KeyboardEvent) => {
      if (holding && released(holding, e)) open();
    };
    const open = () => {
      if (!picked.current) return;
      const item = latest.current.items.find((i) => i.agentId === picked.current);
      if (!item) return select(null);
      picked.current = null; // 枠は、開いたしるしに残す
      opened.current = { agentId: item.agentId, at: Date.now() };
      const done = !!item.session && latest.current.actions.openSession(item.session, true);
      if (!done && item.hint) latest.current.actions.toast(item.hint);
    };
    const cancel = () => {
      // 開いた直後は、Claude Desktop が少しのあいだ手前に出てから戻る（mac/behind.swift）。そのあいだに選び始めた分は消さない
      if (opened.current && Date.now() - opened.current.at < KEEP_MS) return;
      select(null);
    };
    const unlisten = listenShortcuts(
      ['next', 'prev'],
      (action, e, shortcut) => {
        if (latest.current.busy) return;
        e?.preventDefault();
        holding = shortcut;
        select(nextSelection(latest.current.items.map((i) => i.agentId), picked.current ?? opened.current?.agentId ?? null, action === 'next' ? 1 : -1));
      },
      open,
    );
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', cancel);
    return () => {
      unlisten();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', cancel);
      // 別のタブに移ったら、選びかけも、最後に開いたしるしも残さない
      opened.current = null;
      select(null);
    };
  }, [dispatch, active]);
}
