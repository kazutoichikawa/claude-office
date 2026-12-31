import { useEffect, useRef, useState } from 'react';
import { useApp } from '@/app/AppContext';
import { useUntilClosed } from '@/components/dialogs/Modal';
import { ConfirmFooter, ErrorLine, useFieldForm } from '@/components/dialogs/parts';
import { SHELF_TITLE_MAX, SHELF_URL_MAX, shelfUrlLabel, validateShelfItem } from '@/domain/rules';
import type { ShelfItem } from '@/domain/types';

type Screen = { kind: 'list'; focusId?: string } | { kind: 'form'; item?: ShelfItem } | { kind: 'delete'; item: ShelfItem };

/** 本棚パネルの中身。資料の一覧と、追加・編集・削除の画面を入れ替える */
export function ShelfBody({ zoneId }: { zoneId: string }) {
  const [screen, setScreen] = useState<Screen>({ kind: 'list' });
  const back = (focusId?: string) => setScreen({ kind: 'list', focusId });
  if (screen.kind === 'list') return <ShelfList zoneId={zoneId} focusId={screen.focusId} go={setScreen} />;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Esc で一覧に戻すだけ（ボタンでも戻れる）
    <div
      className="shelfpform"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        // 本棚ごと閉じない。変換を取り消す Esc では戻らない
        e.stopPropagation();
        if (!e.nativeEvent.isComposing) back(screen.item?.id);
      }}
    >
      {screen.kind === 'form' ? <ShelfForm zoneId={zoneId} item={screen.item} back={back} /> : <DeleteShelfItem item={screen.item} back={back} />}
    </div>
  );
}

function ShelfList({ zoneId, focusId, go }: { zoneId: string; focusId?: string; go: (s: Screen) => void }) {
  const { state } = useApp();
  const items = state.shelfItems.filter((i) => i.departmentId === zoneId);
  const listRef = useRef<HTMLUListElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: 一覧が出たときだけ。戻ってきたらその資料、はじめは最初の資料（無ければ追加）へ
  useEffect(() => {
    const links = [...(listRef.current?.querySelectorAll<HTMLElement>('.shelfpi') ?? [])];
    (links.find((a) => a.dataset.itemId === focusId) ?? links[0] ?? addRef.current)?.focus();
  }, []);
  return (
    <>
      <ul className="shelfpl" ref={listRef}>
        {!items.length && <li className="shelfpempty">資料はまだありません</li>}
        {items.map((i) => (
          <li key={i.id} className="shelfprow">
            <a
              className="shelfpi"
              data-item-id={i.id}
              href={i.url}
              title={i.url}
              rel="noopener noreferrer"
              target="_blank"
            >
              <span className="shelfpn">{i.title}</span>
              <span className="shelfpp">{shelfUrlLabel(i.url)}</span>
            </a>
            <button type="button" className="zedit" title="編集" aria-label={`${i.title}を編集`} onClick={() => go({ kind: 'form', item: i })}>
              ✎
            </button>
            <button type="button" className="zedit" title="削除" aria-label={`${i.title}を削除`} onClick={() => go({ kind: 'delete', item: i })}>
              🗑
            </button>
          </li>
        ))}
      </ul>
      <div className="shelfpadd">
        <button ref={addRef} type="button" className="padd" onClick={() => go({ kind: 'form' })}>
          ＋ 資料を追加
        </button>
      </div>
    </>
  );
}

/** 資料の追加（item なし）・編集 */
function ShelfForm({ zoneId, item, back }: { zoneId: string; item?: ShelfItem; back: (focusId?: string) => void }) {
  const { actions } = useApp();
  const untilClosed = useUntilClosed();
  const { inputRef, error, setError, busy, setBusy, fail } = useFieldForm();
  const [title, setTitle] = useState(item?.title ?? '');
  const [url, setUrl] = useState(item?.url ?? '');

  const onSubmit = async () => {
    const check = validateShelfItem({ title, url });
    if (!check.ok) return setError(check.error);
    setBusy(true);
    const res = await untilClosed(actions.saveShelfItem(zoneId, check.value, item?.id));
    if (!res) return;
    if (!res.ok) return fail(res.error, false);
    back(res.id);
  };

  return (
    <form
      className="dform"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void onSubmit();
      }}
      onInput={() => setError('')}
    >
      <label className="dfield">
        <span className="dfieldname">資料の名前</span>
        <input ref={inputRef} className="dinput" type="text" autoComplete="off" maxLength={SHELF_TITLE_MAX} value={title} disabled={busy} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="dfield">
        <span className="dfieldname">URL</span>
        <input
          className="dinput"
          type="url"
          autoComplete="off"
          spellCheck={false}
          maxLength={SHELF_URL_MAX}
          placeholder="https://…"
          value={url}
          disabled={busy}
          onChange={(e) => setUrl(e.target.value)}
        />
      </label>
      <ErrorLine error={error} />
      <div className="dfoot">
        <button type="button" className="dbtn" disabled={busy} onClick={() => back(item?.id)}>
          ← 戻る
        </button>
        <button type="submit" className="dbtn primary" disabled={busy}>
          {busy ? '保存しています…' : item ? '保存する' : '追加する'}
        </button>
      </div>
    </form>
  );
}

/** 資料を外す確認 */
function DeleteShelfItem({ item, back }: { item: ShelfItem; back: (focusId?: string) => void }) {
  const { actions } = useApp();
  const [error, setError] = useState('');
  return (
    <>
      <p className="dlead">{`「${item.title}」を本棚から削除します。リンク先の資料は消えません。`}</p>
      <ErrorLine error={error} />
      <ConfirmFooter backLabel="← 戻る" onBack={() => back(item.id)} onOk={() => actions.deleteShelfItem(item.id)} onError={setError} onDone={() => back()} />
    </>
  );
}
