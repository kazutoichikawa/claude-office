/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FRONT_DECOR, roomDecor, SIDE_DECOR } from '@/domain/roomDecor';

const SIZE: Record<string, readonly [number, number]> = { ...SIDE_DECOR, ...FRONT_DECOR };
const ids = Array.from({ length: 200 }, (_, i) => `dept-${i}`);

test('roomDecor は、同じ部署ならいつも同じで、部署が違えば違う部屋になる', () => {
  assert.deepEqual(roomDecor('dept-1', 264, 144), roomDecor('dept-1', 264, 144));
  assert.ok(new Set(ids.map((id) => JSON.stringify(roomDecor(id, 264, 144)))).size > 190);
});

test('roomDecor の家具は、重ならず、壁ぎわに収まり、入口と歩く場所をふさがない', () => {
  for (const [W, H] of [[124, 144], [264, 144], [404, 144], [1104, 144], [124, 187], [404, 400]])
    for (const id of ids) {
      const { items, rug } = roomDecor(id, W, H);
      assert.ok(rug.x >= 4 && rug.x + rug.width <= W - 4);
      const boxes = items.map((d) => ({ x: d.x, y: d.y, r: d.x + SIZE[d.kind][0], b: d.y + SIZE[d.kind][1] }));
      assert.ok(boxes.length >= 3);
      for (const [i, a] of boxes.entries()) {
        assert.ok(a.x >= 4 && a.r <= W - 4 && a.y >= 40 && a.b <= H - 4, id);
        assert.ok(a.r <= 26 || a.x >= W - 26 || a.y >= H - 25, `${id}: 歩く場所にかかっている`);
        assert.ok(a.r <= W / 2 - 12 || a.x >= W / 2 + 12, `${id}: 入口をふさいでいる`);
        for (const b of boxes.slice(i + 1)) assert.ok(a.r <= b.x || b.r <= a.x || a.b <= b.y || b.b <= a.y, `${id}: 重なっている`);
      }
    }
});

test('roomDecor は、部屋の高さが変わっても同じ家具を置く', () => {
  for (const id of ids) assert.deepEqual(roomDecor(id, 264, 300).items.map((d) => d.kind), roomDecor(id, 264, 144).items.map((d) => d.kind));
});
