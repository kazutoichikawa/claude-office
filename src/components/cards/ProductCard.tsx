import { useApp } from '../../app/AppContext';
import type { Product } from '../../domain/types';

/** プロダクト1件（アイコン・名前・説明）。押すとプロダクトの詳細を開く */
export function ProductCard({ product }: { product: Product }) {
  const { dispatch } = useApp();
  return (
    <li>
      <button
        type="button"
        className="pbtn"
        aria-haspopup="dialog"
        data-product-id={product.id}
        onClick={() =>
          dispatch({
            type: 'dialog/open',
            dialog: { kind: 'productDetail', productId: product.id },
            returnTo: { productId: product.id, zoneId: product.departmentId },
          })
        }
      >
        <div className="pic">{product.icon}</div>
        <div>
          <div className="pn">{product.name}</div>
          {product.description ? <div className="pd">{product.description}</div> : null}
        </div>
      </button>
    </li>
  );
}
