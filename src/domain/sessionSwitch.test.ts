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

test('viewKey: ⌘1 はオフィス、⌘2 はタスク。ほかの組み合わせは無視', () => {
  assert.equal(viewKey(press('1', { metaKey: true })), 'sessions');
  assert.equal(viewKey(press('2', { metaKey: true })), 'tasks');
  assert.equal(viewKey(press('3', { metaKey: true })), null);
  assert.equal(viewKey(press('1')), null);
  for (const mod of ['ctrlKey', 'altKey', 'shiftKey'] as const) assert.equal(viewKey(press('1', { metaKey: true, [mod]: true })), null);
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
