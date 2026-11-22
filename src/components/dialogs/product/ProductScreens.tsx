import { Fragment, useState, type ReactNode } from 'react';
import { useApp } from '../../../app/AppContext';
import type { ZoneLayout } from '../../../game/world/officeLayout';
import type { Product, ProductInput } from '../../../domain/types';
import {
  DOC_PATH_MAX,
  formatYen,
  obsidianFolderUrl,
  PRODUCT_DESCRIPTION_MAX,
  PRODUCT_NAME_MAX,
  validateProductInput,
} from '../../../domain/rules';
import { useUntilClosed } from '../Modal';
import { ConfirmFooter, DialogHeader, ErrorLine, useFocusOnMount, useFieldForm } from '../office/parts';
import { KIND, sum, type ProductNav as Nav } from './shared';

const TITLE_ID = 'pdlg-title';

/** プロダクトの詳細 */
export function ProductDetail({ nav, zone, product: p, initialError }: { nav: Nav; zone: ZoneLayout; product: Product; initialError?: string }) {
  const costsRef = useFocusOnMount<HTMLButtonElement>();
  const zoneId = zone.dept.id;
  const total = (kind: 'costs' | 'sales', ref?: typeof costsRef) => {
    const rows = p[kind];
    return (
      <button
        ref={ref}
        type="button"
        className="ditem pdtotal"
        onClick={() => nav.go({ kind: 'ledger', ledger: kind, productId: p.id })}
      >
        <span className="dtext">
          <span className="dlabel">{KIND[kind].name}合計</span>
          <span className="dsub">{rows.length}件・押すと内訳</span>
        </span>
        <span className="pdamount">{formatYen(sum(rows))}</span>
        <span className="pdchev">›</span>
      </button>
    );
  };
  const fact = (label: string, value: ReactNode) => (
    <Fragment key={label}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </Fragment>
  );
  return (
    <>
      <DialogHeader zone={zone} title="プロダクトの詳細" onClose={nav.close} titleId={TITLE_ID} />
      <div className="pdtitle">
        <h3 className="pdname">
          <span className="pdicon">{p.icon}</span>
          {p.name}
        </h3>
        <button type="button" className="dbtn" onClick={() => nav.go({ kind: 'productForm', zoneId, productId: p.id })}>
          編集
        </button>
      </div>
      {p.description ? <p className="pddesc">{p.description}</p> : null}
      <dl className="pdfacts">
        {p.url
          ? fact(
              'URL',
              <a className="pdurl" href={p.url} target="_blank" rel="noopener noreferrer">
                {p.url}
              </a>,
            )
          : null}
        {p.docPath
          ? fact(
              '資料',
              <div className="pddoc">
                <span className="pddocpath">{p.docPath}</span>
                <button
                  type="button"
                  className="dbtn"
                  title="Obsidian で資料フォルダを開く"
                  onClick={() => {
                    window.location.href = obsidianFolderUrl(p.docPath!);
                  }}
                >
                  📂 資料を見る
                </button>
              </div>,
            )
          : null}
        {fact('目標売上', formatYen(p.targetRevenue))}
      </dl>
      <div className="dmenu">
        {total('costs', costsRef)}
        {total('sales')}
      </div>
      <ErrorLine error={initialError} />
      <div className="dfoot">
        <button type="button" className="dbtn danger" onClick={() => nav.go({ kind: 'deleteProduct', productId: p.id })}>
          削除
        </button>
        <button type="button" className="dbtn" onClick={nav.close}>
          閉じる
        </button>
      </div>
    </>
  );
}

/** プロダクトの作成（product なし）・編集 */
export function ProductForm({ nav, zone, product: p, initialError }: { nav: Nav; zone: ZoneLayout; product?: Product; initialError?: string }) {
  const { actions } = useApp();
  const untilClosed = useUntilClosed();
  const zoneId = zone.dept.id;
  const { inputRef, error, setError, busy, setBusy, fail } = useFieldForm(initialError);
  const [name, setName] = useState(p?.name ?? '');
  const [desc, setDesc] = useState(p?.description ?? '');
  const [target, setTarget] = useState(p ? String(p.targetRevenue) : '');
  const [url, setUrl] = useState(p?.url ?? '');
  const [doc, setDoc] = useState(p?.docPath ?? '');

  const onSubmit = async () => {
    const check = validateProductInput(
      {
        name,
        description: desc,
        // 空欄は 0 として扱う
        targetRevenue: target.trim() === '' ? 0 : target,
        url,
        docPath: doc,
      },
      false,
    );
    if (!check.ok) return setError(check.error);
    setBusy(true);
    const input = check.value as ProductInput;
    if (p) {
      const res = await untilClosed(actions.updateProduct(p.id, input));
      if (!res) return;
      if (res.ok) return nav.go({ kind: 'productDetail', productId: p.id });
      return fail(res.error, false);
    }
    const res = await untilClosed(actions.createProduct(zoneId, input));
    if (!res) return;
    if (res.ok) return nav.goReturning({ kind: 'productDetail', productId: res.id }, { zoneId, productId: res.id });
    fail(res.error, false);
  };

  return (
    <>
      <DialogHeader zone={zone} title={p ? 'プロダクトを編集' : 'プロダクトを追加'} onClose={nav.close} titleId={TITLE_ID} />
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
          <span className="dfieldname">プロダクト名</span>
          <input
            ref={inputRef}
            className="dinput"
            type="text"
            autoComplete="off"
            maxLength={PRODUCT_NAME_MAX}
            value={name}
            disabled={busy}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="dfield">
          <span className="dfieldname">詳細</span>
          <textarea className="dinput" maxLength={PRODUCT_DESCRIPTION_MAX} rows={5} value={desc} disabled={busy} onChange={(e) => setDesc(e.target.value)} />
        </label>
        <label className="dfield">
          <span className="dfieldname">目標売上（円）</span>
          <input
            className="dinput"
            type="text"
            autoComplete="off"
            inputMode="numeric"
            placeholder="例: 500000"
            value={target}
            disabled={busy}
            onChange={(e) => setTarget(e.target.value)}
          />
        </label>
        <label className="dfield">
          <span className="dfieldname">URL</span>
          <input
            className="dinput"
            type="url"
            autoComplete="off"
            placeholder="https://…"
            value={url}
            disabled={busy}
            onChange={(e) => setUrl(e.target.value)}
          />
        </label>
        <label className="dfield">
          <span className="dfieldname">資料フォルダ（Obsidian の保管庫の中のパス）</span>
          <input
            className="dinput"
            type="text"
            autoComplete="off"
            maxLength={DOC_PATH_MAX}
            placeholder="例: Claude Company/副業"
            value={doc}
            disabled={busy}
            onChange={(e) => setDoc(e.target.value)}
          />
        </label>
        <ErrorLine error={error} />
        <div className="dfoot">
          <button
            type="button"
            className="dbtn"
            disabled={busy}
            onClick={() => (p ? nav.go({ kind: 'productDetail', productId: p.id }) : nav.close())}
          >
            {p ? '← 戻る' : 'キャンセル'}
          </button>
          <button type="submit" className="dbtn primary" disabled={busy}>
            {busy ? '保存しています…' : p ? '保存する' : '追加する'}
          </button>
        </div>
      </form>
    </>
  );
}

/** プロダクト削除の確認 */
export function DeleteProduct({ nav, zone, product: p, initialError }: { nav: Nav; zone: ZoneLayout; product: Product; initialError?: string }) {
  const { actions } = useApp();
  const [error, setError] = useState(initialError ?? '');
  const rows = p.costs.length + p.sales.length;
  return (
    <>
      <DialogHeader zone={zone} title="プロダクトを削除" onClose={nav.close} titleId={TITLE_ID} />
      <p className="dlead">
        {`プロダクト「${p.name}」を削除します。${rows ? `費用・売上実績の ${rows} 行も削除されます。` : ''}この操作は元に戻せません。`}
      </p>
      <ErrorLine error={error} />
      <ConfirmFooter
        backLabel="← 戻る"
        onBack={() => nav.go({ kind: 'productDetail', productId: p.id })}
        onOk={() => actions.deleteProduct(p.id)}
        onError={setError}
        onDone={nav.close}
      />
    </>
  );
}
