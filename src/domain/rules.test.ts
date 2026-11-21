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
} from './rules';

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
