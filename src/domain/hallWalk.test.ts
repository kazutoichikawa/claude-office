/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hallCells, hallRoute, nearestHall, type Hall, type Point } from '@/domain/hallWalk';

const hall: Hall = {
  x: 10, y: 170, width: 380, height: 30,
  gaps: [{ x: 142, from: 30, to: 152 }, { x: 282, from: 30, to: 152 }, { x: 212, from: 214, to: 340 }],
};

test('hallCells は通路からはみ出さず、横に並ぶ持ち場は重ならない', () => {
  for (const height of [30, 120]) for (let n = 1; n <= 14; n++) { // 120 は、余白を埋めて高くなった通路
    const area = { ...hall, height };
    const cells = hallCells(area, n);
    assert.equal(cells.length, n);
    for (const [i, c] of cells.entries()) {
      assert.ok(c.width > 0 && c.x >= area.x && c.x + c.width <= area.x + area.width + 0.01);
      assert.ok(c.y >= area.y && c.y + c.height <= area.y + area.height);
      for (const d of cells.slice(i + 1)) if (c.y === d.y) assert.ok(c.x + c.width <= d.x || d.x + d.width <= c.x);
    }
  }
});

test('hallRoute は通路とすきまだけを通り、部屋を横切らない', () => {
  const inHall = (p: Point) => p.x >= hall.x && p.x <= hall.x + hall.width && p.y >= hall.y && p.y <= hall.y + hall.height;
  const cell = hallCells(hall, 5)[2];
  let at: Point = { x: cell.x, y: cell.y };
  const visited = new Set<number>();
  for (let i = 0; i < 3000; i++)
    for (const next of hallRoute(at, cell, hall)) {
      // 通路の中の移動か、同じすきまの中のまっすぐ縦の移動だけ
      const gap = hall.gaps.find((g) => g.x === at.x && g.x === next.x);
      assert.ok((inHall(at) && inHall(next)) || gap, `${JSON.stringify(at)} → ${JSON.stringify(next)}`);
      if (gap && !inHall(next)) visited.add(gap.x);
      at = next;
    }
  assert.equal(visited.size, 3);
});

test('nearestHall は、落とした場所にいちばん近い段の、通路かすきまの中を返す', () => {
  const halls = [hall, { ...hall, y: 360 }];
  assert.deepEqual(nearestHall(halls, { x: 100, y: 180 }), { row: 0, x: 100, y: 180 });
  assert.deepEqual(nearestHall(halls, { x: 142, y: 90 }), { row: 0, x: 142, y: 90 }); // すきまの中なら、そのまま
  assert.deepEqual(nearestHall(halls, { x: 500, y: 400 }), { row: 1, x: 390, y: 390 });
});
