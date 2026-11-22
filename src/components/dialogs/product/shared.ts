import type { LedgerKind } from '../../../domain/types';

export const KIND: Record<LedgerKind, { name: string; item: '費用項目' | '売上項目' }> = {
  costs: { name: '費用', item: '費用項目' },
  sales: { name: '売上', item: '売上項目' },
};

export const sum = (rows: { amount: number }[]) => rows.reduce((t, r) => t + r.amount, 0);

import type { ReturnTarget } from '../../../app/store';
import type { Nav } from '../office/parts';

/** 画面から使う操作。goReturning は、戻り先（フォーカスを戻すボタン）も更新して別の画面へ進む */
export interface ProductNav extends Nav {
  goReturning(dialog: Parameters<Nav['go']>[0], returnTo: ReturnTarget): void;
}
