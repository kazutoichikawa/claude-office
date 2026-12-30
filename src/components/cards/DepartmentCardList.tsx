import { useMemo, useRef, useState, type DragEvent } from 'react';
import { useApp, useWorld } from '@/app/AppContext';
import { useSeatOrder } from '@/app/useOfficeScene';
import { DepartmentCard } from '@/components/cards/DepartmentCard';

const OPEN_KEY = 'claude-company.openDepartments';
/** 開いている部署カードの ID（次に開いたときも同じにする。読めなければ全部閉じる） */
function loadOpen(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(OPEN_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * フロアの下に並ぶ部署カードの一覧と、最後の「部署を追加」。
 * カードの ⠿ をドラッグする（または ← → キー）と並び替え、フロアの部屋も同じ順に並ぶ
 */
export function DepartmentCardList() {
  const { dispatch, actions } = useApp();
  const { byZone } = useSeatOrder();
  const world = useWorld();
  const listRef = useRef<HTMLDivElement>(null);
  /** 保存しているあいだ、新しい並びで先に見せる（失敗したら捨てて元に戻す） */
  const [optimistic, setOptimistic] = useState<string[] | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [mark, setMark] = useState<{ id: string; after: boolean } | null>(null);
  const saving = useRef(false);
  const [openIds, setOpenIds] = useState(loadOpen);
  const toggle = (id: string) => {
    const next = openIds.includes(id) ? openIds.filter((x) => x !== id) : [...openIds, id];
    setOpenIds(next);
    try {
      localStorage.setItem(OPEN_KEY, JSON.stringify(next));
    } catch {
      /* 保存できなくても開閉はできる */
    }
  };

  const zones = useMemo(() => {
    if (!optimistic) return world.zones;
    const byId = new Map(world.zones.map((z) => [z.dept.id, z]));
    const ordered = optimistic.map((id) => byId.get(id)).filter((z): z is NonNullable<typeof z> => !!z);
    return ordered.length === world.zones.length ? ordered : world.zones;
  }, [world, optimistic]);
  const order = () => zones.map((z) => z.dept.id);

  /** 並び順が変わっていれば保存する。動かしたカードのつまみにフォーカスを戻す */
  const commit = async (ids: string[], movedZoneId: string) => {
    if (saving.current || ids.join() === order().join()) return;
    saving.current = true;
    setOptimistic(ids);
    try {
      await actions.reorderDepartments(ids); // 失敗なら下で捨てて元の並びに戻る
    } finally {
      saving.current = false;
      setOptimistic(null);
      requestAnimationFrame(() => {
        listRef.current?.querySelector<HTMLElement>(`.zgrip[data-zone-id="${CSS.escape(movedZoneId)}"]`)?.focus();
      });
    }
  };

  const dropTarget = (e: DragEvent): { id: string; after: boolean } | null => {
    const card = (e.target as HTMLElement | null)?.closest<HTMLElement>('.zc[data-zone-card]');
    const id = card?.dataset.zoneCard;
    if (!card || !id || id === draggingId) return null;
    const r = card.getBoundingClientRect();
    return { id, after: e.clientX > r.left + r.width / 2 };
  };

  const onDragOver = (e: DragEvent) => {
    if (!draggingId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const t = dropTarget(e);
    setMark((m) => (m?.id === t?.id && m?.after === t?.after ? m : t));
  };

  const onDrop = (e: DragEvent) => {
    const moving = draggingId;
    if (!moving) return;
    e.preventDefault();
    const t = dropTarget(e);
    setMark(null);
    if (!t) return;
    const ids = order().filter((id) => id !== moving);
    ids.splice(ids.indexOf(t.id) + (t.after ? 1 : 0), 0, moving);
    void commit(ids, moving);
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: ドラッグで落とす先の受け皿。キーボードでは各カードの ⠿ で ← → を使って並び替える
    <div ref={listRef} className={saving.current || optimistic ? 'zones busy' : 'zones'} onDragOver={onDragOver} onDrop={onDrop}>
      {zones.map((z) => {
        const id = z.dept.id;
        return (
          <DepartmentCard
            key={id}
            zone={z}
            agents={byZone[id] ?? []}
            open={openIds.includes(id)}
            onToggle={() => toggle(id)}
            dragging={draggingId === id}
            dropMark={mark?.id === id ? (mark.after ? 'after' : 'before') : null}
            onDragStart={(e) => {
              if (saving.current) return e.preventDefault();
              setDraggingId(id);
              e.dataTransfer.setData('text/plain', id);
              e.dataTransfer.effectAllowed = 'move';
              const card = (e.currentTarget as HTMLElement).closest('.zc');
              if (card) e.dataTransfer.setDragImage(card, 24, 16);
            }}
            onDragEnd={() => {
              setDraggingId(null);
              setMark(null);
            }}
            onMove={(delta) => {
              const ids = order();
              const i = ids.indexOf(id);
              const j = i + delta;
              if (j < 0 || j >= ids.length) return;
              [ids[i], ids[j]] = [ids[j], ids[i]];
              void commit(ids, id);
            }}
          />
        );
      })}
      <button
        type="button"
        className="zc zadd"
        aria-haspopup="dialog"
        onClick={() => dispatch({ type: 'dialog/open', dialog: { kind: 'createDepartment' } })}
      >
        <span className="zaddicon">＋</span>
        <span>部署を追加</span>
      </button>
    </div>
  );
}
