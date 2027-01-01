import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useApp, useWorld } from '@/app/AppContext';
import { agentIdOf } from '@/app/ids';
import { waitingDialog, type DialogState, type MenuState } from '@/app/store';
import { useSeatOrder } from '@/app/useOfficeScene';
import { KindIcon, kindLabel } from '@/components/KindIcon';
import type { StartKind } from '@/domain/types';
import { LOBBY_ID } from '@/game/world/officeLayout';
import { SEATS_PER_DEPARTMENT } from '@/domain/rules';
import { agentStateOf } from '@/domain/sessionState';

const GAP = 8;

interface Item {
  icon: ReactNode;
  label: string;
  danger?: boolean;
  disabled?: boolean;
  /** 開く画面。無ければ run */
  dialog?: DialogState;
  run?: () => void;
}
/** 線で区切るまとまり。title は見出し */
interface Group {
  title?: string;
  items: Item[];
}

/**
 * 押した場所に浮かぶメニュー（モーダルにしない）。一覧の Claude・部署と、オフィスの Claude の右クリック、フロアの看板、フロアの何もないところのダブルクリックで開く。
 * 上下キーで選び、Esc・Tab・メニューの外を押す・ウインドウを離れると閉じる。
 */
export function FloatingMenu() {
  const { state } = useApp();
  const { menu } = state;
  // 別の対象や場所で開き直したら、作り直して位置とフォーカスをやり直す
  return menu ? <Menu key={`${menu.kind === 'agent' ? menu.agentId : menu.zoneId}:${menu.x}:${menu.y}`} menu={menu} /> : null;
}

function Menu({ menu }: { menu: MenuState }) {
  const { dispatch } = useApp();
  const content = useMenuContent(menu);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: menu.x, top: menu.y });
  const close = useCallback(() => dispatch({ type: 'menu/close' }), [dispatch]);
  const gone = !content;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setPos({
      left: Math.max(GAP, Math.min(menu.x, window.innerWidth - el.offsetWidth - GAP)),
      top: Math.max(GAP, Math.min(menu.y, window.innerHeight - el.offsetHeight - GAP)),
    });
    el.focus();
  }, [menu]);

  // 対象が（別の画面などで）消えたら閉じる
  useEffect(() => {
    if (gone) close();
  }, [gone, close]);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('blur', close);
      window.removeEventListener('resize', close);
    };
  }, [close]);

  if (!content) return null;

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      close();
      if (menu.kind === 'newSession') return;
      const id = menu.kind === 'agent' ? `.slitem[data-agent-id="${CSS.escape(menu.agentId)}"]` : `.zlabel[data-zone-id="${CSS.escape(menu.zoneId)}"]`;
      document.querySelector<HTMLElement>(id)?.focus();
      return;
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const list = [...(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])];
    const now = list.indexOf(document.activeElement as HTMLElement);
    list[now < 0 ? (step > 0 ? 0 : list.length - 1) : (now + step + list.length) % list.length]?.focus();
  };
  const pick = (item: Item) => {
    if (!item.dialog) {
      close();
      return item.run?.();
    }
    dispatch({ type: 'dialog/open', dialog: item.dialog, returnTo: menu.kind === 'agent' ? { agentId: menu.agentId } : { zoneId: menu.zoneId ?? undefined } });
  };

  return (
    <div ref={ref} className="fmenu" role="menu" aria-label={content.title} tabIndex={-1} style={pos} onKeyDown={onKeyDown} onContextMenu={(e) => e.preventDefault()}>
      <p className="fmenuh">{content.title}</p>
      {content.groups.map((g, n) => (
        <Fragment key={g.title ?? n}>
          {n ? <hr /> : null}
          {g.title ? <p className="fmenuh">{g.title}</p> : null}
          {g.items.map((item, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: 同じ名前の項目もあり、開いているあいだに並びは変わらない
            <button key={i} type="button" role="menuitem" className={item.danger ? 'danger' : undefined} disabled={item.disabled} onClick={() => pick(item)}>
              <i className="fmenui">{item.icon}</i>
              <span className="fmenul">{item.label}</span>
            </button>
          ))}
        </Fragment>
      ))}
    </div>
  );
}

const START_KINDS: StartKind[] = ['chat', 'cowork', 'scheduler', 'code'];

/** メニューの中身。対象がいなければ null。紐づけは、まだ紐づいていないときだけ出す（紐づいたものは、一覧を押せば開く） */
function useMenuContent(menu: MenuState): { title: string; groups: Group[] } | null {
  const { state, actions, scene, dispatch } = useApp();
  const { zones } = useWorld();
  const { byZone } = useSeatOrder();

  if (menu.kind === 'agent') {
    const { agentId } = menu;
    const session = state.sessions.find((s) => agentIdOf(s.id) === agentId);
    if (!session) return null;
    const items: Item[] = [
      { icon: '✎', label: '名前を変更', dialog: { kind: 'renameAgent', agentId } },
      { icon: '🗑', label: 'セッションを削除', danger: true, dialog: { kind: 'deleteSession', agentId } },
    ];
    if (agentStateOf(session) === 'unlinked') items.unshift({ icon: '🔗', label: 'セッションを紐づける', dialog: { kind: 'linkUrl', agentId } });
    return { title: session.title, groups: [{ items }] };
  }

  if (menu.kind === 'newSession') {
    const { zoneId: to, at } = menu;
    const name = to && zones.find((z) => z.dept.id === to)?.dept.name;
    if (to && !name) return null;
    if (to && (byZone[to] ?? []).length >= SEATS_PER_DEPARTMENT) return { title: `${name}`, groups: [{ items: [{ icon: '＋', label: `満席です（${SEATS_PER_DEPARTMENT}席）`, disabled: true }] }] };
    const create = async (kind: StartKind) => {
      scene?.spawnAt(to ?? LOBBY_ID, at.x, at.y);
      const res = await actions.addSession(to, actions.suggestName(to), kind);
      if (!res.ok) {
        if (scene) scene.dropped = null;
        return actions.toast(res.error);
      }
      actions.openUrl(res.openUrl);
      dispatch({ type: 'dialog/open', dialog: waitingDialog(kind, res.agentId, res.openUrl) });
    };
    const items = START_KINDS.map((kind): Item => ({ icon: <KindIcon kind={kind} color="currentColor" />, label: kindLabel(kind), run: () => void create(kind) }));
    return { title: name ? `${name}にセッションを作る` : '部署に属さないセッションを作る', groups: [{ items }] };
  }

  const { zoneId } = menu;
  const index = zones.findIndex((z) => z.dept.id === zoneId);
  const dept = zones[index]?.dept;
  if (!dept) return null;
  const full = (byZone[zoneId] ?? []).length >= SEATS_PER_DEPARTMENT;
  const move = (delta: -1 | 1) => () => {
    const ids = zones.map((z) => z.dept.id);
    [ids[index], ids[index + delta]] = [ids[index + delta], ids[index]];
    void actions.reorderDepartments(ids);
  };
  const first: Item[] = [{ icon: '＋', label: full ? `満席です（${SEATS_PER_DEPARTMENT}席）` : 'セッションを追加', disabled: full, dialog: { kind: 'addSession', zoneId } }];
  if (!dept.claudeProjectUrl) first.unshift({ icon: '🔗', label: 'プロジェクトを紐づける', dialog: { kind: 'departmentProject', zoneId } });
  return {
    title: dept.name,
    groups: [
      { items: first },
      {
        title: 'プロダクト',
        items: [
          ...state.products.filter((p) => p.departmentId === zoneId).map((p): Item => ({ icon: p.icon, label: p.name, dialog: { kind: 'productDetail', productId: p.id } })),
          { icon: '＋', label: 'プロダクトを追加', dialog: { kind: 'productForm', zoneId } },
        ],
      },
      {
        items: [
          { icon: '✎', label: '部署名を変更', dialog: { kind: 'renameDepartment', zoneId } },
          { icon: '←', label: '前へ移動', disabled: index <= 0, run: move(-1) },
          { icon: '→', label: '次へ移動', disabled: index >= zones.length - 1, run: move(1) },
          { icon: '🗑', label: '部署を削除', danger: true, dialog: { kind: 'deleteDepartment', zoneId } },
        ],
      },
    ],
  };
}
