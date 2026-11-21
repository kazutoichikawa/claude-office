# プロダクトの作成・編集・削除 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 部署カードからプロダクトを作成・編集・削除し、プロダクトの詳細で費用合計・売上合計とその内訳（1行ずつ即保存）を扱えるようにする。

**Architecture:** DB に `products` の列追加と子テーブル `product_costs` / `product_sales` を足し、Hono の API に CRUD の口を追加する。入力チェックは `src/domain/rules.ts` に置いて画面とサーバーで共用する。画面は新しい `ProductDialogs`（専用の `<dialog>`）で詳細・フォーム・内訳を出し、`main.ts` が保存結果を `products` に反映して部署カードを描き直す。

**Tech Stack:** TypeScript, Vite, Hono + pg + Drizzle（`drizzle-kit generate`）, Node の組み込みテストランナー（`tsx --test`、依存の追加なし）

**Spec:** `docs/superpowers/specs/2026-11-21-product-crud-design.md`

## Global Constraints

- プロダクト名・費用項目・売上項目：前後の空白を除いて 1〜40 文字（`[...s].length` で数える）
- 詳細：空可、5000 文字以内
- 目標売上・金額：0 以上 2,147,483,647 以下の整数（小数・負数・文字列は不可）
- URL：空なら null。それ以外は `http:` / `https:` の URL のみ
- 新規プロダクトの icon は `'📦'`、sort_order は 0
- 部署内でプロダクト名は UNIQUE（既存制約 `products_department_id_name_key`）。違反は 409
- 内訳の行は追加順（`created_at`, `id`）に並べる
- エラーは `{ error: '日本語のメッセージ' }`
- モック（DB 未接続）の保存系は `'API に接続できないため、プロダクトを保存できません'` を投げる
- 金額表示は `¥` ＋ `Intl.NumberFormat('ja-JP')`（例 `¥120,000`）

## Review Focus

- 金額欄に `1.5`・`-1`・`１２０`（全角）・空欄 → 全角数字は半角にして受け付け、それ以外は入力欄の下にエラー（Task 1 のテストで固定）
- 同じ部署で同名のプロダクトを作成／改名 → 409 のメッセージ「この部署には同じ名前のプロダクトがあります」をフォームに表示（Task 2 の curl で確認）
- プロダクトを削除 → 費用・売上の行も消える（Task 2 の curl で確認）
- 部署を削除 → その部署のプロダクトと子の行が消え、画面のデータからも外れる（既存の `products.filter` で外れることを Task 4 で確認）
- 詳細の長文に改行・`<script>` を含む → 改行を保ってそのまま文字として表示（`textContent` と `white-space: pre-wrap`、Task 4 で確認）

---

### Task 1: 入力チェックと型（domain）

**Files:**
- Modify: `src/domain/types.ts`（`Product` を拡張、`LedgerRow` を追加）
- Modify: `src/domain/rules.ts`（定数とチェック関数）
- Create: `src/domain/rules.test.ts`
- Modify: `package.json`（`"test": "tsx --test src/**/*.test.ts"`）

**Interfaces:**
- Produces:
  - `interface LedgerRow { id: string; item: string; amount: number }`
  - `interface Product { id; departmentId; icon; name; description: string; targetRevenue: number; url: string | null; costs: LedgerRow[]; sales: LedgerRow[] }`
  - `PRODUCT_NAME_MAX = 40`, `PRODUCT_DESCRIPTION_MAX = 5000`, `LEDGER_ITEM_MAX = 40`, `AMOUNT_MAX = 2147483647`
  - `type Check<T> = { ok: true; value: T } | { ok: false; error: string }`
  - `validateProductName(raw: unknown): Check<string>`
  - `validateProductDescription(raw: unknown): Check<string>`（undefined/null は `''`）
  - `validateAmount(raw: unknown, label: string): Check<number>`（number または数字の文字列。全角数字・`,` は取り除いて解釈。エラー文は `${label}は0以上の整数で入力してください` / `${label}が大きすぎます`）
  - `validateProductUrl(raw: unknown): Check<string | null>`（空・undefined・null → null）
  - `validateLedgerItem(raw: unknown, label: string): Check<string>`
  - `validateProductInput(raw: unknown, partial: boolean): Check<{ name?: string; description?: string; targetRevenue?: number; url?: string | null }>`（partial=false なら name 必須、省略項目は description `''` / targetRevenue 0 / url null）
  - `validateLedgerInput(raw: unknown, label: '費用項目' | '売上項目'): Check<{ item: string; amount: number }>`
  - `formatYen(n: number): string`

- [ ] **Step 1: テストを書く**（`node:test` + `node:assert/strict`）

```ts
test('validateAmount', () => {
  assert.deepEqual(validateAmount('120000', '金額'), { ok: true, value: 120000 });
  assert.deepEqual(validateAmount('１２０,０００', '金額'), { ok: true, value: 120000 });
  assert.equal(validateAmount('1.5', '金額').ok, false);
  assert.equal(validateAmount(-1, '金額').ok, false);
  assert.equal(validateAmount('', '金額').ok, false);
  assert.equal(validateAmount(2147483648, '金額').ok, false);
});
test('validateProductName', () => {
  assert.deepEqual(validateProductName('  LINEスタンプ '), { ok: true, value: 'LINEスタンプ' });
  assert.equal(validateProductName('').ok, false);
  assert.equal(validateProductName('あ'.repeat(41)).ok, false);
});
test('validateProductUrl', () => {
  assert.deepEqual(validateProductUrl(''), { ok: true, value: null });
  assert.deepEqual(validateProductUrl('https://example.com/a'), { ok: true, value: 'https://example.com/a' });
  assert.equal(validateProductUrl('javascript:alert(1)').ok, false);
  assert.equal(validateProductUrl('example.com').ok, false);
});
test('validateProductInput', () => {
  assert.deepEqual(validateProductInput({ name: 'A' }, false), { ok: true, value: { name: 'A', description: '', targetRevenue: 0, url: null } });
  assert.deepEqual(validateProductInput({ targetRevenue: '500' }, true), { ok: true, value: { targetRevenue: 500 } });
  assert.equal(validateProductInput({}, false).ok, false);
  assert.equal(validateProductInput({ description: 'x'.repeat(5001), name: 'A' }, false).ok, false);
});
test('formatYen', () => assert.equal(formatYen(120000), '¥120,000'));
```

- [ ] **Step 2:** `npm test` → 未定義で FAIL
- [ ] **Step 3:** 型・関数を実装
- [ ] **Step 4:** `npm test` → PASS。`npm run typecheck` は Product 拡張で他所が壊れるので、`MockDataSource.getProducts` 等の型エラーは Task 3 で解消（このタスクでは `tsc` の失敗が `Product` の新項目不足だけであることを確認）
- [ ] **Step 5: Commit** `プロダクトの入力チェックと型を追加`

### Task 2: DB と API

**Files:**
- Modify: `server/db/schema.ts`（`products` に `targetRevenue` / `url` / `createdAt`、`description` / `icon` に default、`productCosts` / `productSales` を追加。CHECK：金額・目標売上 `>= 0`、item 1〜40 文字、name 1〜40 文字）
- Create: `drizzle/0012_*.sql`（`npm run db:generate` で生成）
- Modify: `server/repository.ts`
- Modify: `server/index.ts`

**Interfaces:**
- Consumes: Task 1 の検証関数と型
- Produces（repository）:
  - `listProducts(): Promise<Product[]>`（子の行を含む。並びは既存どおり）
  - `createProduct(departmentId: string, input: { name: string; description: string; targetRevenue: number; url: string | null }): Promise<Product | 'no-department' | 'duplicate'>`
  - `updateProduct(id: string, patch: Partial<…同上>): Promise<Product | null | 'duplicate'>`
  - `deleteProduct(id: string): Promise<boolean>`
  - `addLedgerRow(kind: 'costs' | 'sales', productId: string, row: { item: string; amount: number }): Promise<LedgerRow | null>`（プロダクトが無ければ null）
  - `updateLedgerRow(kind, productId: string, rowId: string, row: { item?: string; amount?: number }): Promise<LedgerRow | null>`
  - `deleteLedgerRow(kind, productId: string, rowId: string): Promise<boolean>`
  - 同名違反は pg のエラーコード `23505` で判定
- Produces（API）：spec の表どおり。`/products/:id/:kind` の `kind` は `costs` | `sales` のみ（それ以外は 404）

- [ ] **Step 1:** スキーマを書き、`npm run db:generate` → 生成 SQL が ALTER と CREATE TABLE 2つだけであることを目視
- [ ] **Step 2:** `npm run db:migrate` → 成功
- [ ] **Step 3:** repository と API を実装。`npm run typecheck` のサーバー側が通る
- [ ] **Step 4: curl で確認**（API は 8787。`D` は既存の部署 ID）

```bash
P=$(curl -s -XPOST localhost:8787/api/products -H 'content-type: application/json' -d '{"departmentId":"'$D'","name":"テスト品","targetRevenue":1000}' | jq -r .id)
curl -s -XPOST localhost:8787/api/products -H 'content-type: application/json' -d '{"departmentId":"'$D'","name":"テスト品"}' -o /dev/null -w '%{http_code}\n'   # 409
curl -s -XPOST localhost:8787/api/products/$P/costs -H 'content-type: application/json' -d '{"item":"外注","amount":300}'          # 201 {id,item,amount}
curl -s -XPOST localhost:8787/api/products/$P/sales -H 'content-type: application/json' -d '{"item":"10月","amount":-1}' -w '%{http_code}\n'  # 400
curl -s localhost:8787/api/products | jq '.[] | select(.id=="'$P'") | {targetRevenue, costs, sales}'
curl -s -XDELETE localhost:8787/api/products/$P -w '%{http_code}\n'   # 204
psql … -c "select count(*) from product_costs where product_id='$P'"   # 0
```

- [ ] **Step 5: Commit** `プロダクトと費用・売上実績の DB と API を追加`

### Task 3: データ取得口

**Files:**
- Modify: `src/services/dataSource.ts`

**Interfaces:**
- Produces（`CompanyDataSource` に追加。Http は Task 2 の API を呼ぶ、Mock は Global Constraints の文言で throw）:
  - `createProduct(departmentId: string, input: ProductInput): Promise<Product>`
  - `updateProduct(id: string, input: ProductInput): Promise<Product>`
  - `deleteProduct(id: string): Promise<void>`
  - `addLedgerRow(kind: LedgerKind, productId: string, row: { item: string; amount: number }): Promise<LedgerRow>`
  - `updateLedgerRow(kind: LedgerKind, productId: string, rowId: string, row: { item: string; amount: number }): Promise<LedgerRow>`
  - `deleteLedgerRow(kind: LedgerKind, productId: string, rowId: string): Promise<void>`
  - `type LedgerKind = 'costs' | 'sales'`、`type ProductInput = { name: string; description: string; targetRevenue: number; url: string | null }`（`src/domain/types.ts` に置く）

- [ ] **Step 1:** 実装。DELETE の 204 は `res.json()` しないよう `request` を分岐
- [ ] **Step 2:** `npm run typecheck` → PASS（Task 1 で残った型エラーもここで解消）
- [ ] **Step 3: Commit** `プロダクトの保存をデータ取得口に追加`

### Task 4: 画面（ダイアログと部署カード）

**Files:**
- Create: `src/ui/ProductDialogs.ts`
- Modify: `src/ui/components/ProductCard.ts`（`<li>` の中を `<button class="pbtn">` にして押せるように）
- Modify: `src/ui/components/DepartmentCard.ts`（プロダクト欄の最後に「＋ プロダクトを追加」ボタン、`DepartmentCardHandlers` に `onProduct(productId, opener)` / `onAddProduct(zoneId, opener)`）
- Modify: `src/main.ts`（`ProductDialogs` の生成と配線、保存後に `products` を差し替えて `cards.setProducts(products)`、トースト）
- Modify: `src/style.css`（`.pbtn`、`.padd`、詳細の `.dpdesc{white-space:pre-wrap}`、金額行、内訳の行）

**Interfaces:**
- Consumes: Task 1 の検証・`formatYen`、Task 3 の型
- Produces:

```ts
interface ProductDialogDeps {
  zone(zoneId: string): ZoneLayout | undefined;
  product(productId: string): Product | undefined;   // 最新の画面データ
  create(zoneId: string, input: ProductInput): Promise<{ ok: true; id: string } | { ok: false; error: string }>;
  update(productId: string, input: ProductInput): Promise<Result>;
  remove(productId: string): Promise<Result>;
  addRow(kind: LedgerKind, productId: string, row: { item: string; amount: number }): Promise<Result>;
  updateRow(kind: LedgerKind, productId: string, rowId: string, row: { item: string; amount: number }): Promise<Result>;
  removeRow(kind: LedgerKind, productId: string, rowId: string): Promise<Result>;
}
class ProductDialogs {
  constructor(deps: ProductDialogDeps);
  openDetail(productId: string, opener?: HTMLElement): void;   // 詳細（費用合計・売上合計の行は押すと openLedger）
  openCreate(zoneId: string, opener?: HTMLElement): void;      // 保存後は作ったプロダクトの openDetail
  // 内部: openEdit, openDeleteConfirm, openLedger(kind, productId), openRowForm(kind, productId, rowId?), openRowDeleteConfirm
}
```

- 画面の流れ・表示項目は spec の「画面」のとおり。見出しは `プロダクトの詳細` / `プロダクトを追加` / `プロダクトを編集` / `費用の内訳` / `売上の内訳` / `費用を追加` / `売上を追加`。
- URL は `<a target="_blank" rel="noopener noreferrer">`。
- フォームのエラーは既存の `.derr` に出し、入力値は保持する。

- [ ] **Step 1:** 実装し `npm run typecheck` → PASS
- [ ] **Step 2: ブラウザで確認**（preview `claude-company`）
  - A1 で「＋ プロダクトを追加」→ 名前・詳細（改行と `<script>` を含む）・目標売上 `500000`・URL を入れて保存 → 詳細が開き、改行を保って文字のまま表示、部署カードの件数が 1
  - 編集で名前を変える → カードに反映
  - 費用合計 › → 「＋ 費用を追加」で `デザイン外注 / 100000`、`申請手数料 / 20000` → 合計 `¥120,000`、詳細に戻ると費用合計 `¥120,000`
  - 金額 `1.5` → エラー表示、入力は残る。`１２０` → 保存できる
  - 行の ✎ で金額変更、🗑 で削除（確認あり）→ 合計が変わる
  - 同名で作成 → 409 のメッセージ
  - プロダクトを削除（確認あり）→ カードから消える
  - コンソールにエラーなし
- [ ] **Step 3:** 確認用に作ったプロダクトを削除して DB を元に戻す
- [ ] **Step 4: Commit** `部署カードからプロダクトと費用・売上の内訳を編集できるようにする`

### Task 5: ドキュメント

**Files:**
- Modify: `README.md`（API の表に新しい口、データモデルの図に `product_costs` / `product_sales`、プロダクトの列、ファイル構成に `ProductDialogs.ts`、`npm test`）

- [ ] **Step 1:** 追記
- [ ] **Step 2: Commit** `README にプロダクトの編集機能を追記`（spec・plan もこのコミットに含める）
