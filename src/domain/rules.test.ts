/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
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
  shelfUrlLabel,
  validateShelfItem,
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
    value: { name: 'A', description: '', targetRevenue: 0, url: null },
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

test('validateShelfItem は Web の URL を受け付ける', () => {
  assert.deepEqual(validateShelfItem({ title: ' 議事録 ', url: ' https://docs.google.com/document/d/1/edit?tab=t.0#h ' }), {
    ok: true,
    value: { title: '議事録', url: 'https://docs.google.com/document/d/1/edit?tab=t.0#h' },
  });
  assert.equal(validateShelfItem({ title: 'a', url: 'http://localhost:3000' }).ok, true);
});

test('validateShelfItem は、名前か URL が無い・開くと危ない・長すぎるものを断る', () => {
  for (const url of ['', 'example.com', 'javascript:alert(1)', 'JavaScript:alert(1)', 'data:text/html,x', 'file:///etc/hosts', 'obsidian://open?vault=V&file=a', `https://a.jp/${'x'.repeat(2000)}`, null])
    assert.equal(validateShelfItem({ title: 'a', url }).ok, false, String(url).slice(0, 30));
  assert.equal(validateShelfItem({ title: ' ', url: 'https://a.jp' }).ok, false);
  assert.equal(validateShelfItem({ title: 'あ'.repeat(81), url: 'https://a.jp' }).ok, false);
  assert.equal(validateShelfItem(null).ok, false);
});

test('shelfUrlLabel は行き先を読みやすくする', () => {
  assert.equal(shelfUrlLabel('https://example.com/'), 'example.com');
  assert.equal(shelfUrlLabel('https://example.com/%E8%B3%87%E6%96%99/a?x=1'), 'example.com/資料/a');
  assert.equal(shelfUrlLabel('https://example.com/%E8'), 'example.com/%E8');
});
