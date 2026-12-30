/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextSelection, switchStep, viewKey } from '@/domain/sessionSwitch';

const press = (key: string, mods: Partial<Record<'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey', boolean>> = {}) => ({
  key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods,
});

test('switchStep: control + ] は下へ、control + [ は上へ。ほかの組み合わせは無視', () => {
  assert.equal(switchStep(press(']', { ctrlKey: true })), 1);
  assert.equal(switchStep(press('\u001d', { ctrlKey: true })), 1);
  assert.equal(switchStep(press('[', { ctrlKey: true })), -1);
  assert.equal(switchStep(press('[')), null);
  assert.equal(switchStep(press(']')), null);
  assert.equal(switchStep(press(']', { metaKey: true })), null);
  assert.equal(switchStep(press(']', { ctrlKey: true, altKey: true })), null);
  assert.equal(switchStep(press('Escape', { ctrlKey: true })), null);
});

test('viewKey: control + 1 はオフィス、control + 2 はタスク。ほかの組み合わせは無視', () => {
  assert.equal(viewKey(press('1', { ctrlKey: true })), 'sessions');
  assert.equal(viewKey(press('2', { ctrlKey: true })), 'tasks');
  assert.equal(viewKey({ ...press('\u0000', { ctrlKey: true }), code: 'Digit2' }), 'tasks');
  assert.equal(viewKey(press('3', { ctrlKey: true })), null);
  assert.equal(viewKey(press('1')), null);
  assert.equal(viewKey(press('1', { metaKey: true })), null);
  for (const mod of ['metaKey', 'altKey', 'shiftKey'] as const) assert.equal(viewKey(press('1', { ctrlKey: true, [mod]: true })), null);
});

test('nextSelection: 先頭から下へ進み、端で回る。消えた選択は最初から', () => {
  const ids = ['a', 'b', 'c'];
  assert.equal(nextSelection(ids, null, 1), 'a');
  assert.equal(nextSelection(ids, 'a', 1), 'b');
  assert.equal(nextSelection(ids, 'c', 1), 'a');
  assert.equal(nextSelection(ids, null, -1), 'c');
  assert.equal(nextSelection(ids, 'a', -1), 'c');
  assert.equal(nextSelection(ids, 'gone', 1), 'a');
  assert.equal(nextSelection([], null, 1), null);
});
