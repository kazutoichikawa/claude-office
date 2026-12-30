import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BELT, computeFactory, crewSpots, exitArea, exitOf, statusAt, WALL } from '@/game/world/factoryLayout';

test('computeFactory は、横長の枠では1段、縦長の枠では2段に並べ、決めた枠にはちょうど収める', () => {
  assert.equal(computeFactory(0, false).cols, 4);
  assert.equal(computeFactory(0.3, true).cols, 4);
  assert.equal(computeFactory(1.1, true).cols, 2);
  for (const ratio of [0.2, 0.36, 0.7, 1.4]) {
    const w = computeFactory(ratio, true, 5);
    assert.ok(Math.abs(w.height / w.width - ratio) < 0.03, `${ratio} → ${w.height / w.width}`);
    assert.deepEqual(w.stations?.map((s) => s.kind), ['backlog', 'todo', 'doing', 'review']);
  }
});

test('crewSpots は、人数が増えても、持ち場の壁とベルトコンベアのあいだに重ならないよう並べる', () => {
  for (const n of [1, 2, 3, 6, 9]) {
    const s = computeFactory(0, false, n).stations?.[2];
    assert.ok(s);
    const spots = crewSpots(s, n);
    assert.equal(new Set(spots.map((p) => `${p.x},${p.y}`)).size, n);
    for (const p of spots) assert.ok(p.x > s.x + 8 && p.x < s.x + s.width - 8 && p.y > s.y + WALL && p.y < s.y + s.height - BELT, `${n}人 ${p.x},${p.y}`);
  }
});

test('statusAt は、落とした持ち場のステータスを返し、出荷口の付近なら完了にする', () => {
  for (const ratio of [0.3, 1.1]) {
    const { stations = [], width } = computeFactory(ratio, true);
    for (const s of stations) assert.equal(statusAt(stations, s.x + 20, s.y + s.height / 2), s.kind);
    const exit = exitOf(stations);
    assert.equal(statusAt(stations, exit.x, exit.y), 'done');
    assert.equal(statusAt(stations, exit.x, exit.y + 40), 'review');
    assert.equal(statusAt(stations, width + 5, 50), null);
    // レビュー中で立っている Claude の足元は、出荷口の付近に入らない
    const area = exitArea(stations);
    for (const n of [1, 3, 9]) for (const p of crewSpots(stations[3], n)) assert.ok(p.y > area.y + area.height, `${n}人`);
  }
});
