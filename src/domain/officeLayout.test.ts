/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Department } from '@/domain/types';
import { computeWorld, doorOf, exitRoute, hallFloor, movedPoint, officeExit, sameShape } from '@/game/world/officeLayout';

const depts = ['a', 'b', 'c', 'd'].map((id) => ({ id }) as Department);
const people = [1, 8, 9, 2];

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

test('computeWorld は、高さを決めたら、どの縦横比でも枠にちょうど収める', () => {
  for (const d of [depts, depts.slice(0, 1), []])
    for (let ratio = 0.1; ratio < 3; ratio += 0.05) {
      const w = computeWorld(d, 6, people, 14, ratio, true);
      assert.ok(Math.abs(w.height - w.width * ratio) <= 1, `${ratio}`);
      for (const z of w.zones) assert.ok(z.ox + z.width <= w.width - 8 && z.oy + z.height <= w.height - 8);
    }
});

test('movedPoint は、大きさが変わっても、通路の人は通路に、すきまの人はすきまに残す', () => {
  const from = computeWorld(depts, 4, people, 14, 0.8);
  for (const to of [computeWorld(depts, 4, people, 14, 0.85), computeWorld(depts, 4, people, 14, 0.6, true)]) {
    assert.ok(sameShape(from, to));
    for (const [i, h] of from.halls.entries()) {
      const t = to.halls[i];
      for (const f of [0, 0.5, 1]) {
        const p = movedPoint(from, to, { x: h.x + h.width * f, y: h.y + h.height * f });
        assert.ok(p.x >= t.x - 0.01 && p.x <= t.x + t.width + 0.01 && p.y >= t.y - 0.01 && p.y <= t.y + t.height + 0.01);
      }
      for (const [k, g] of h.gaps.entries()) {
        if (g.to > h.y) continue;
        const p = movedPoint(from, to, { x: g.x, y: h.y - 60 });
        assert.ok(p.x === t.gaps[k].x && p.y < t.y && p.y > t.y - to.roomHeight);
      }
    }
  }
});

test('doorOf の入口は、どの部屋でも、すぐ下の通路に面している', () => {
  for (const ratio of [0, 0.5, 1.2]) {
    const w = computeWorld(depts, 6, people, 5, ratio);
    for (const z of w.zones) {
      const door = doorOf(z);
      const hall = w.halls.map(hallFloor).find((h) => h.y === door.y);
      assert.ok(hall && door.x > hall.x && door.x < hall.x + hall.width);
    }
  }
});

test('officeExit は、オフィスの右下にあり、部屋にかからない', () => {
  for (const ratio of [0, 0.5, 1, 2])
    for (const waiting of [0, 14]) {
      const w = computeWorld(depts, 6, people, waiting, ratio);
      const exit = officeExit(w);
      assert.ok(exit.x > w.width / 2 && exit.x + exit.width <= w.width && exit.y + exit.height <= w.height);
      for (const z of w.zones) assert.ok(exit.y >= z.oy + z.height);
    }
});

test('exitRoute は、部屋の入口とすきまを通って、右下の出口で終わる', () => {
  for (const ratio of [0, 0.8, 1.2]) {
    const w = computeWorld(depts, 4, people, 14, ratio);
    const inRoom = (x: number, y: number) => w.zones.find((z) => x > z.ox && x < z.ox + z.width && y > z.oy && y < z.oy + z.height);
    const starts = [...w.zones.map((z) => ({ x: z.ox + 40, y: z.oy + 60 })), ...w.halls.map((h) => ({ x: h.x + 5, y: h.y + 2 }))];
    for (const from of starts) {
      const home = inRoom(from.x, from.y);
      const route = [from, ...exitRoute(w, from)];
      const end = route[route.length - 1];
      assert.ok(end.x > w.width - 8 && end.x <= w.width && end.y > officeExit(w).y && end.y < w.height - 8);
      for (const [i, b] of route.slice(1).entries())
        for (let t = 0; t <= 1; t += 0.05) {
          const a = route[i];
          const room = inRoom(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
          // ほかの部屋に入るのは、すきまの無い段（1部屋だけの段）を通り抜けるときだけ
          if (room && room !== home) assert.equal(w.zones.filter((z) => z.oy === room.oy).length, 1);
        }
    }
  }
});
