import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useApp } from '../../app/AppContext';
import type { DialogState, ReturnTarget } from '../../app/store';
import { computeWorld, type ZoneLayout } from '../../game/world/officeLayout';
import { Modal } from './Modal';
import { DeleteLedgerRow, Ledger, LedgerRowForm } from './product/LedgerScreens';
import { DeleteProduct, ProductDetail, ProductForm } from './product/ProductScreens';
import type { Product } from '../../domain/types';
import type { ProductNav } from './product/shared';

type ProductDialogState = Extract<
  DialogState,
  { kind: 'productDetail' | 'productForm' | 'deleteProduct' | 'ledger' | 'ledgerRowForm' | 'deleteLedgerRow' }
>;
const PRODUCT_KINDS = new Set<string>(['productDetail', 'productForm', 'deleteProduct', 'ledger', 'ledgerRowForm', 'deleteLedgerRow']);
const isProduct = (d: DialogState | null): d is ProductDialogState => !!d && PRODUCT_KINDS.has(d.kind);

/** 画面の種類と対象（プロダクト・部署・行）。これが変わったら別の画面に入ったとみなす */
function screenKey(d: ProductDialogState): string {
  switch (d.kind) {
    case 'productForm':
      return `${d.kind}:${d.zoneId}:${d.productId ?? ''}`;
    case 'ledger':
      return `${d.kind}:${d.productId}:${d.ledger}`;
    case 'ledgerRowForm':
      return `${d.kind}:${d.productId}:${d.ledger}:${d.rowId ?? ''}`;
    case 'deleteLedgerRow':
      return `${d.kind}:${d.productId}:${d.ledger}:${d.rowId}`;
    default:
      return `${d.kind}:${d.productId}`;
  }
}

/**
 * プロダクトのモーダル（画面を入れ替えて使う）。
 *
 * - 詳細：名前・詳細・URL・資料（Obsidian で開く）・目標売上・費用合計・売上合計（合計を押すと内訳）・編集・削除
 * - 内訳：費用／売上実績の行の一覧。1行ずつ追加・編集・削除し、そのたびに保存する
 */
export function ProductDialog() {
  const { state, dispatch } = useApp();
  const { departments, products, returnTo } = state;
  const dialog = isProduct(state.dialog) ? state.dialog : null;

  const zones = useMemo(() => computeWorld(departments).zones, [departments]);

  const productId = dialog && 'productId' in dialog ? dialog.productId : undefined;
  const product = productId ? products.find((p) => p.id === productId) : undefined;
  const zoneId = dialog && 'zoneId' in dialog ? dialog.zoneId : product?.departmentId;
  const zone = zoneId ? zones.find((z) => z.dept.id === zoneId) : undefined;

  /** 対象（プロダクト・部署）が（別の画面などで）消えた */
  const missing = !!dialog && (!zone || (!!productId && !product));
  /** 対象の行が消えたら内訳へ戻る */
  const ledgerKind = dialog && 'ledger' in dialog ? dialog.ledger : undefined;
  const rowId = dialog && 'rowId' in dialog ? dialog.rowId : undefined;
  const rowMissing = !!product && !!ledgerKind && !!rowId && !product[ledgerKind].some((r) => r.id === rowId);

  const nav = useMemo<ProductNav>(
    () => ({
      close: () => dispatch({ type: 'dialog/close' }),
      go: (d) => dispatch({ type: 'dialog/open', dialog: d }),
      goReturning: (d, to) => dispatch({ type: 'dialog/open', dialog: d, returnTo: to }),
    }),
    [dispatch],
  );

  useEffect(() => {
    if (missing) nav.close();
  }, [missing, nav]);
  useEffect(() => {
    if (!missing && rowMissing && ledgerKind && productId) nav.go({ kind: 'ledger', ledger: ledgerKind, productId });
  }, [missing, rowMissing, ledgerKind, productId, nav]);

  // ---------- 閉じたあとのフォーカスの戻り先 ----------
  // 閉じるとストアの returnTo は消えるので、開いているあいだ覚えておく
  const lastReturnTo = useRef<ReturnTarget | null>(null);
  if (dialog) lastReturnTo.current = returnTo ?? lastReturnTo.current;
  const returnFocus = useCallback((): HTMLElement | null => {
    const t = lastReturnTo.current;
    lastReturnTo.current = null;
    if (!t) return null;
    const q = (sel: string) => document.querySelector<HTMLElement>(sel);
    const byProduct = t.productId ? q(`.pbtn[data-product-id="${CSS.escape(t.productId)}"]`) : null;
    if (byProduct) return byProduct;
    return t.zoneId ? q(`[data-zone-card="${CSS.escape(t.zoneId)}"] .zprod .padd`) : null;
  }, []);

  const open = !!dialog && !missing;
  const key = dialog ? screenKey(dialog) : null;

  return (
    <Modal open={open} labelledBy="pdlg-title" className="dlg pdlg" onClose={nav.close} returnFocus={returnFocus}>
      {open && dialog && zone ? <Screen key={key} dialog={dialog} nav={nav} zone={zone} product={product} /> : null}
    </Modal>
  );
}

function Screen({ dialog, nav, zone, product }: { dialog: ProductDialogState; nav: ProductNav; zone: ZoneLayout; product?: Product }) {
  if (dialog.kind === 'productForm') return <ProductForm nav={nav} zone={zone} product={product} initialError={dialog.error} />;
  if (!product) return null;
  switch (dialog.kind) {
    case 'productDetail':
      return <ProductDetail nav={nav} zone={zone} product={product} initialError={dialog.error} />;
    case 'deleteProduct':
      return <DeleteProduct nav={nav} zone={zone} product={product} initialError={dialog.error} />;
    case 'ledger':
      return <Ledger nav={nav} zone={zone} product={product} kind={dialog.ledger} focusRowId={dialog.focusRowId} initialError={dialog.error} />;
    case 'ledgerRowForm':
      return <LedgerRowForm nav={nav} zone={zone} product={product} kind={dialog.ledger} rowId={dialog.rowId} initialError={dialog.error} />;
    case 'deleteLedgerRow':
      return <DeleteLedgerRow nav={nav} zone={zone} product={product} kind={dialog.ledger} rowId={dialog.rowId} initialError={dialog.error} />;
  }
}
