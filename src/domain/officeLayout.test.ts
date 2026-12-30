/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Department } from '@/domain/types';
import { computeWorld, stretchY } from '@/game/world/officeLayout';

const depts = ['a', 'b', 'c', 'd'].map((id) => ({ id }) as Department);
const people = [1, 4, 5, 2];

test('computeWorld は、どの縦横比でも余白を残さず、部屋と通路が重ならない', () => {
  for (let ratio = 0; ratio < 3; ratio += 0.05)
    for (const waiting of [0, 5, 14]) {
      const w = computeWorld(depts, 6, people, waiting, ratio);
      assert.ok(w.height >= Math.floor(w.width * ratio));
      const last = w.halls[w.halls.length - 1];
      assert.ok(last.y + last.height <= w.height - 8);
      for (const z of w.zones) {
        assert.ok(z.ox + z.width <= w.width - 8);
        for (const h of w.halls) assert.ok(h.y > z.oy + z.height || h.y + h.height < z.oy);
      }
    }
});

test('computeWorld は、縦に余裕があれば、伸ばす前に段を増やす', () => {
  assert.equal(computeWorld(depts, 6, people, 14).halls.length, 1);
  assert.ok(computeWorld(depts, 6, people, 14, 0.8).halls.length > 1);
  // 5カラムだと、2人の部屋が1段を占めてしまうので選ばない
  assert.equal(computeWorld(depts, 6, people, 14, 0.52).halls.length, 1);
});

test('stretchY は、通路の人は通路に、すきまの人はすきまに残す', () => {
  const from = computeWorld(depts, 4, people, 14, 0.8);
  const to = computeWorld(depts, 4, people, 14, 0.85);
  assert.equal(from.halls.length, to.halls.length);
  for (const [i, h] of from.halls.entries()) {
    const t = to.halls[i];
    for (const f of [0, 0.5, 1]) {
      const y = stretchY(from, to, h.y + h.height * f);
      assert.ok(y >= t.y - 0.01 && y <= t.y + t.height + 0.01);
    }
    const gap = stretchY(from, to, h.y - 60);
    assert.ok(gap < t.y && gap > t.y - to.roomHeight);
  }
});
