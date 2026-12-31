/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_TEXT_SIZE, readTextSize, TEXT_SIZES, textScale } from '@/domain/textSize';

test('readTextSize は、知らない値をはじめの大きさにする', () => {
  for (const { id } of TEXT_SIZES) assert.equal(readTextSize(id), id);
  for (const v of [null, undefined, '', 'huge', 1.3, {}]) assert.equal(readTextSize(v), DEFAULT_TEXT_SIZE);
  assert.equal(textScale(DEFAULT_TEXT_SIZE), 1);
});

test('TEXT_SIZES は、小さい順に並ぶ', () => {
  const scales = TEXT_SIZES.map((s) => s.scale);
  assert.deepEqual(scales, [...scales].sort((a, b) => a - b));
});
