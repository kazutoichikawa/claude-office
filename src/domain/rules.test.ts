/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  floorColumns,
  formatYen,
  cellOf,
  nextFreeCell,
  validateDepartmentOrder,
  validateAmount,
  validateLedgerInput,
  validateProductDescription,
  validateProductInput,
  validateProductName,
  validateProductUrl,
  validateDocPath,
  docPathLabel,
  obsidianFolderUrl,
} from '@/domain/rules';

test('validateAmount', () => {
  assert.deepEqual(validateAmount('120000', '金額'), { ok: true, value: 120000 });
  assert.deepEqual(validateAmount('１２０,０００', '金額'), { ok: true, value: 120000 });
  assert.deepEqual(validateAmount(0, '金額'), { ok: true, value: 0 });
  assert.equal(validateAmount('1.5', '金額').ok, false);
  assert.equal(validateAmount(-1, '金額').ok, false);
  assert.equal(validateAmount('', '金額').ok, false);
  assert.equal(validateAmount(null, '金額').ok, false);
  assert.equal(validateAmount(2147483648, '金額').ok, false);
  assert.deepEqual(validateAmount(2147483647, '金額'), { ok: true, value: 2147483647 });
});

test('validateProductName', () => {
  assert.deepEqual(validateProductName('  LINEスタンプ '), { ok: true, value: 'LINEスタンプ' });
  assert.equal(validateProductName('').ok, false);
  assert.equal(validateProductName('あ'.repeat(41)).ok, false);
  assert.equal(validateProductName('あ'.repeat(40)).ok, true);
});

test('validateProductUrl', () => {
  assert.deepEqual(validateProductUrl(''), { ok: true, value: null });
  assert.deepEqual(validateProductUrl(undefined), { ok: true, value: null });
  assert.deepEqual(validateProductUrl('https://example.com/a'), { ok: true, value: 'https://example.com/a' });
  assert.equal(validateProductUrl('javascript:alert(1)').ok, false);
  assert.equal(validateProductUrl('example.com').ok, false);
});

test('validateProductInput', () => {
  assert.deepEqual(validateProductInput({ name: 'A' }, false), {
    ok: true,
    value: { name: 'A', description: '', targetRevenue: 0, url: null, docPath: null },
  });
  assert.deepEqual(validateProductInput({ targetRevenue: '500' }, true), { ok: true, value: { targetRevenue: 500 } });
  assert.equal(validateProductInput({}, false).ok, false);
  assert.equal(validateProductInput(null, false).ok, false);
  assert.equal(validateProductInput({ name: 'A', description: 'x'.repeat(5001) }, false).ok, false);
});

test('validateLedgerInput', () => {
  assert.deepEqual(validateLedgerInput({ item: ' 外注 ', amount: '300' }, '費用項目'), {
    ok: true,
    value: { item: '外注', amount: 300 },
  });
  assert.equal(validateLedgerInput({ item: '', amount: 1 }, '費用項目').ok, false);
  assert.equal(validateLedgerInput({ item: 'a', amount: -1 }, '売上項目').ok, false);
});

test('formatYen', () => assert.equal(formatYen(120000), '¥120,000'));

test('validateProductDescription keeps indentation and blank lines', () => {
  assert.deepEqual(validateProductDescription('  字下げ\n\n  次の段落'), { ok: true, value: '  字下げ\n\n  次の段落' });
  assert.deepEqual(validateProductDescription('   \n  '), { ok: true, value: '' });
  assert.deepEqual(validateProductDescription(undefined), { ok: true, value: '' });
});

test('nextFreeCell fills two rows top-then-bottom, growing to the right', () => {
  assert.deepEqual(nextFreeCell([]), { col: 0, row: 0 });
  assert.deepEqual(nextFreeCell([{ col: 0, row: 0 }]), { col: 0, row: 1 });
  assert.deepEqual(nextFreeCell([{ col: 0, row: 0 }, { col: 0, row: 1 }]), { col: 1, row: 0 });
  // 空いた区画（削除後）を先に埋める
  assert.deepEqual(nextFreeCell([{ col: 0, row: 0 }, { col: 1, row: 0 }, { col: 1, row: 1 }]), { col: 0, row: 1 });
  // 3段目には置かない
  const full = [0, 1, 2].flatMap((col) => [0, 1].map((row) => ({ col, row })));
  assert.deepEqual(nextFreeCell(full), { col: 3, row: 0 });
});

test('cellOf places the i-th department top, bottom, then the next column', () => {
  assert.deepEqual([0, 1, 2, 3, 4].map(cellOf), [
    { col: 0, row: 0 }, { col: 0, row: 1 }, { col: 1, row: 0 }, { col: 1, row: 1 }, { col: 2, row: 0 },
  ]);
});

test('validateDepartmentOrder requires every department exactly once', () => {
  const ids = ['a', 'b', 'c'];
  assert.deepEqual(validateDepartmentOrder(['c', 'a', 'b'], ids), { ok: true, value: ['c', 'a', 'b'] });
  assert.equal(validateDepartmentOrder(['a', 'b'], ids).ok, false);
  assert.equal(validateDepartmentOrder(['a', 'b', 'b'], ids).ok, false);
  assert.equal(validateDepartmentOrder(['a', 'b', 'x'], ids).ok, false);
  assert.equal(validateDepartmentOrder('a,b,c', ids).ok, false);
});

test('validateDocPath', () => {
  assert.deepEqual(validateDocPath('  /Claude Company/副業/ '), { ok: true, value: 'Claude Company/副業' });
  assert.deepEqual(validateDocPath('a\\b'), { ok: true, value: 'a/b' });
  assert.deepEqual(validateDocPath(''), { ok: true, value: null });
  assert.deepEqual(validateDocPath(null), { ok: true, value: null });
  assert.deepEqual(validateDocPath(undefined), { ok: true, value: null });
  assert.equal(validateDocPath('a/../b').ok, false);
  assert.equal(validateDocPath('a'.repeat(301)).ok, false);
  assert.equal(validateDocPath(3).ok, false);
});

test('obsidianFolderUrl はフォルダを Obsidian の検索（path:）で開く', () => {
  assert.equal(
    obsidianFolderUrl('Claude Company/副業'),
    `obsidian://search?vault=Obsidian%20Vault&query=${encodeURIComponent('path:"Claude Company/副業"')}`,
  );
});

test('validateDocPath は Mac のフルパスから保管庫の中のパスを取り出す', () => {
  const want = { ok: true, value: 'Claude Company/副業' };
  assert.deepEqual(validateDocPath('/Users/kazuto.ichikawa/Documents/Obsidian Vault/Claude Company/副業'), want);
  assert.deepEqual(validateDocPath('Users/kazuto.ichikawa/Documents/Obsidian Vault/Claude Company/副業/'), want);
  assert.deepEqual(validateDocPath('~/Documents/Obsidian Vault/Claude Company/副業'), want);
  assert.deepEqual(validateDocPath('Obsidian Vault/Claude Company/副業'), want);
  assert.equal(validateDocPath('/Users/kazuto.ichikawa/Documents/Obsidian Vault').ok, false);
});

test('obsidianFolderUrl は保存済みのフルパス（先頭の / が取れたもの）も保管庫の中のパスにして開く', () => {
  assert.equal(
    obsidianFolderUrl('Users/kazuto.ichikawa/Documents/Obsidian Vault/Claude Company/副業'),
    obsidianFolderUrl('Claude Company/副業'),
  );
});

// Obsidian の「Obsidian URL をコピー」で取った URL を貼ったとき
const COPIED = 'obsidian://open?vault=Obsidian%20Vault&file=Claude%20Company%2F%E5%89%AF%E6%A5%AD%2F%E7%84%A1%E9%A1%8C%E3%81%AE%E3%83%95%E3%82%A1%E3%82%A4%E3%83%AB';

test('validateDocPath は Obsidian の URL（ノートを指す）をそのまま残す', () => {
  assert.deepEqual(validateDocPath(COPIED), { ok: true, value: COPIED });
});

test('validateDocPath は別の保管庫の URL をそのまま残す', () => {
  const other = 'obsidian://open?vault=Work&file=notes%2Fa';
  assert.deepEqual(validateDocPath(other), { ok: true, value: other });
});

test('validateDocPath は開く先の無い Obsidian の URL を受け付けない', () => {
  assert.equal(validateDocPath('obsidian://open?vault=Obsidian%20Vault').ok, false);
  assert.equal(validateDocPath('obsidian://search?vault=Obsidian%20Vault&query=x').ok, false);
});

test('obsidianFolderUrl は保存済みの Obsidian の URL を包まずにそのまま返す', () => {
  assert.equal(obsidianFolderUrl(COPIED), COPIED);
});

test('docPathLabel は URL を読みやすいパスにして見せる', () => {
  assert.equal(docPathLabel('Claude Company/副業'), 'Claude Company/副業');
  assert.equal(docPathLabel(COPIED), 'Claude Company/副業/無題のファイル');
  assert.equal(docPathLabel('Users/kazuto.ichikawa/Documents/Obsidian Vault/Claude Company/副業'), 'Claude Company/副業');
  assert.equal(docPathLabel('obsidian://open?vault=Work&file=notes%2Fa'), 'Work：notes/a');
});

test('validateProductInput の docPath', () => {
  const created = validateProductInput({ name: 'x', docPath: 'a/b' }, false);
  assert.ok(created.ok && created.value.docPath === 'a/b');
  const createdNone = validateProductInput({ name: 'x' }, false);
  assert.ok(createdNone.ok && createdNone.value.docPath === null);
  assert.deepEqual(validateProductInput({ docPath: '' }, true), { ok: true, value: { docPath: null } });
  const untouched = validateProductInput({ name: 'x' }, true);
  assert.ok(untouched.ok && !('docPath' in untouched.value));
});

test('floorColumns は枠の幅で2列・3列を決め、境目では今の列を保つ', () => {
  assert.equal(floorColumns(530, 2), 2);
  assert.equal(floorColumns(839, 2), 2);
  assert.equal(floorColumns(840, 2), 3);
  assert.equal(floorColumns(820, 3), 3);
  assert.equal(floorColumns(799, 3), 2);
});
