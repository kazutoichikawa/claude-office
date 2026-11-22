import { useEffect, useRef, useState } from 'react';
import { useApp } from '../../../app/AppContext';
import type { ZoneLayout } from '../../../game/world/officeLayout';
import type { LedgerKind, Product } from '../../../domain/types';
import { formatYen, LEDGER_ITEM_MAX, validateLedgerInput } from '../../../domain/rules';
import { useUntilClosed } from '../Modal';
import { ConfirmFooter, DialogHeader, ErrorLine, useFieldForm } from '../office/parts';
import { KIND, sum, type ProductNav as Nav } from './shared';

const TITLE_ID = 'pdlg-title';

/** 費用／売上実績の内訳 */
export function Ledger(props: {
  nav: Nav;
  zone: ZoneLayout;
  product: Product;
  kind: LedgerKind;
  focusRowId?: string;
  initialError?: string;
}) {
  const { nav, zone, product: p, kind } = props;
  const rows = p[kind];
  const focusRef = useRef<HTMLButtonElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    (focusRef.current ?? addRef.current)?.focus();
    // 画面に入ったときだけ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <>
      <DialogHeader zone={zone} title={`${KIND[kind].name}の内訳`} onClose={nav.close} titleId={TITLE_ID} />
      <p className="pdsub">{p.name}</p>
      <ul className="pledger" aria-label={`${p.name}の${KIND[kind].name}`}>
        {rows.length ? null : <li className="pempty">{KIND[kind].name}はまだありません</li>}
        {rows.map((r) => (
          <li key={r.id}>
            <span className="plitem">{r.item}</span>
            <span className="plamount">{formatYen(r.amount)}</span>
            <button
              ref={r.id === props.focusRowId ? focusRef : undefined}
              type="button"
              className="zedit"
              title="編集"
              aria-label={`${r.item}を編集`}
              onClick={() => nav.go({ kind: 'ledgerRowForm', ledger: kind, productId: p.id, rowId: r.id })}
            >
              ✎
            </button>
            <button
              type="button"
              className="zedit"
              title="削除"
              aria-label={`${r.item}を削除`}
              onClick={() => nav.go({ kind: 'deleteLedgerRow', ledger: kind, productId: p.id, rowId: r.id })}
            >
              🗑
            </button>
          </li>
        ))}
      </ul>
      <button
        ref={addRef}
        type="button"
        className="ditem padd"
        onClick={() => nav.go({ kind: 'ledgerRowForm', ledger: kind, productId: p.id })}
      >
        {`＋ ${KIND[kind].name}を追加`}
      </button>
      <ErrorLine error={props.initialError} />
      <div className="dfoot">
        <button type="button" className="dbtn" onClick={() => nav.go({ kind: 'productDetail', productId: p.id })}>
          ← 戻る
        </button>
        <span className="pltotal">
          <span>合計 </span>
          <b>{formatYen(sum(rows))}</b>
        </span>
      </div>
    </>
  );
}

/** 行の追加（rowId なし）・編集 */
export function LedgerRowForm(props: {
  nav: Nav;
  zone: ZoneLayout;
  product: Product;
  kind: LedgerKind;
  rowId?: string;
  initialError?: string;
}) {
  const { nav, zone, product: p, kind, rowId } = props;
  const { actions } = useApp();
  const untilClosed = useUntilClosed();
  const row = rowId ? p[kind].find((r) => r.id === rowId) : undefined;
  const { inputRef, error, setError, busy, setBusy, fail } = useFieldForm(props.initialError);
  const [item, setItem] = useState(row?.item ?? '');
  const [amount, setAmount] = useState(row ? String(row.amount) : '');
  const back = () => nav.go({ kind: 'ledger', ledger: kind, productId: p.id });

  const onSubmit = async () => {
    const check = validateLedgerInput({ item, amount }, KIND[kind].item);
    if (!check.ok) return setError(check.error);
    setBusy(true);
    const res = await untilClosed(
      row ? actions.updateRow(kind, p.id, row.id, check.value) : actions.addRow(kind, p.id, check.value),
    );
    if (!res) return;
    if (!res.ok) return fail(res.error, false);
    nav.go({ kind: 'ledger', ledger: kind, productId: p.id, focusRowId: row?.id });
  };

  return (
    <>
      <DialogHeader zone={zone} title={row ? `${KIND[kind].name}を編集` : `${KIND[kind].name}を追加`} onClose={nav.close} titleId={TITLE_ID} />
      <form
        className="dform"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void onSubmit();
        }}
        onInput={() => setError('')}
      >
        <p className="pdsub">{p.name}</p>
        <label className="dfield">
          <span className="dfieldname">{KIND[kind].item}</span>
          <input
            ref={inputRef}
            className="dinput"
            type="text"
            autoComplete="off"
            maxLength={LEDGER_ITEM_MAX}
            value={item}
            disabled={busy}
            onChange={(e) => setItem(e.target.value)}
          />
        </label>
        <label className="dfield">
          <span className="dfieldname">金額（円）</span>
          <input
            className="dinput"
            type="text"
            autoComplete="off"
            inputMode="numeric"
            value={amount}
            disabled={busy}
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>
        <ErrorLine error={error} />
        <div className="dfoot">
          <button type="button" className="dbtn" disabled={busy} onClick={back}>
            ← 戻る
          </button>
          <button type="submit" className="dbtn primary" disabled={busy}>
            {busy ? '保存しています…' : row ? '保存する' : '追加する'}
          </button>
        </div>
      </form>
    </>
  );
}

/** 行の削除の確認 */
export function DeleteLedgerRow(props: {
  nav: Nav;
  zone: ZoneLayout;
  product: Product;
  kind: LedgerKind;
  rowId: string;
  initialError?: string;
}) {
  const { nav, zone, product: p, kind, rowId } = props;
  const { actions } = useApp();
  const [error, setError] = useState(props.initialError ?? '');
  const row = p[kind].find((r) => r.id === rowId);
  const back = () => nav.go({ kind: 'ledger', ledger: kind, productId: p.id });
  if (!row) return null;
  return (
    <>
      <DialogHeader zone={zone} title={`${KIND[kind].name}を削除`} onClose={nav.close} titleId={TITLE_ID} />
      <p className="dlead">{`「${row.item}」（${formatYen(row.amount)}）を削除します。この操作は元に戻せません。`}</p>
      <ErrorLine error={error} />
      <ConfirmFooter
        backLabel="← 戻る"
        onBack={back}
        onOk={() => actions.removeRow(kind, p.id, rowId)}
        onError={setError}
        onDone={back}
      />
    </>
  );
}
