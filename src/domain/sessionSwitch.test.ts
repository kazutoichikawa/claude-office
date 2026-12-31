/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextSelection } from '@/domain/sessionSwitch';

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
