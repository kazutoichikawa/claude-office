/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FRONT_DECOR, roomDecor, SIDE_DECOR } from '@/domain/roomDecor';

const SIZE: Record<string, readonly [number, number]> = { ...SIDE_DECOR, ...FRONT_DECOR };
const ids = Array.from({ length: 200 }, (_, i) => `dept-${i}`);

test('roomDecor は、同じ部署ならいつも同じで、部署が違えば違う部屋になる', () => {
  assert.deepEqual(roomDecor('dept-1'), roomDecor('dept-1'));
  assert.ok(new Set(ids.map((id) => JSON.stringify(roomDecor(id)))).size > 190);
});

test('roomDecor の家具は、重ならず、壁ぎわに収まり、入口と歩く場所をふさがない', () => {
  for (const id of ids) {
    const boxes = roomDecor(id).items.map((d) => ({ x: d.x, y: d.y, r: d.x + SIZE[d.kind][0], b: d.y + SIZE[d.kind][1] }));
    assert.ok(boxes.length >= 4);
    for (const [i, a] of boxes.entries()) {
      assert.ok(a.x >= 4 && a.r <= 180 && a.y >= 60 && a.b <= 184, id);
      assert.ok(a.r <= 26 || a.x >= 158 || a.y >= 163, `${id}: 歩く場所にかかっている`);
      assert.ok(a.r <= 80 || a.x >= 104, `${id}: 入口をふさいでいる`);
      for (const b of boxes.slice(i + 1)) assert.ok(a.r <= b.x || b.r <= a.x || a.b <= b.y || b.b <= a.y, `${id}: 重なっている`);
    }
  }
});
