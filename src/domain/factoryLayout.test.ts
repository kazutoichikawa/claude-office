import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BELT, computeFactory, crewSpots, exitArea, exitOf, loungeSpots, pastime, statusAt, tierCounts, WALL } from '@/game/world/factoryLayout';

test('computeFactory は、横長の枠では横に、縦長の枠では縦に並べ、決めた枠にはちょうど収める', () => {
  assert.equal(computeFactory(0, false).cols, 3);
  assert.equal(computeFactory(0.3, true).cols, 3);
  assert.equal(computeFactory(1.6, true).cols, 1);
  for (const ratio of [0.2, 0.36, 0.7, 1.4]) {
    const w = computeFactory(ratio, true, [[5]]);
    assert.ok(Math.abs(w.height / w.width - ratio) < 0.03, `${ratio} → ${w.height / w.width}`);
    assert.deepEqual(w.stations?.map((s) => s.kind), ['todo', 'doing', 'review']);
  }
});

test('crewSpots は、人数が増えても、持ち場の壁とベルトコンベアのあいだに重ならないよう並べる', () => {
  for (const tiers of [[1], [2], [3], [6], [9], [1, 3, 3, 1], [0, 1, 0, 2], [1, 4, 4, 0]]) {
    const n = tiers.reduce((a, b) => a + b);
    const s = computeFactory(0, false, [tiers]).stations?.[1];
    assert.ok(s);
    const spots = crewSpots(s, tiers);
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
    for (const n of [1, 3, 9]) for (const p of crewSpots(stations[2], [n])) assert.ok(p.y > area.y + area.height, `${n}人`);
  }
});

test('crewSpots は、段が変わると列を変え、上の段ほど奥に置く', () => {
  const s = computeFactory(0, false, [[1, 3, 3, 1]]).stations?.[0];
  assert.ok(s);
  const y = crewSpots(s, [1, 3, 3, 1]).map((p) => p.y);
  assert.ok(y[0] < y[1] && y[3] < y[4] && y[6] < y[7], y.join());
  // 名札とかぶりものの分だけ、列の間隔をあける
  assert.ok(Math.min(...y.slice(1).flatMap((v, i) => (v > y[i] ? [v - y[i]] : []))) >= 27, y.join());
  assert.deepEqual(tierCounts([0, 1, 1, 3]), [1, 2, 0, 1]);
});

test('crewSpots は、同じ階層が2列になったら、2列目を横にずらす（線が重ならないように）。このアプリのタスクはずらさない', () => {
  const s = computeFactory(0, false, [[1, 4]]).stations?.[0];
  assert.ok(s);
  const x = crewSpots(s, [1, 4]).map((p) => p.x);
  assert.ok(x[3] - x[1] >= 14, x.join());
  const local = crewSpots(s, [0, 0, 0, 4]).map((p) => p.x);
  assert.equal(local[2], local[0]);
});

test('エピックがいるときだけ、持ち場の左に休憩スペースを足す。席は重ならず、落としてもステータスは変わらない', () => {
  assert.equal(computeFactory(0, false, [[1]]).lounge, undefined);
  for (const [ratio, fixed] of [[0, false], [0.36, true], [1.6, true]] as const)
    for (const n of [1, 2, 4, 5, 9]) {
      const { lounge, stations = [], width, height } = computeFactory(ratio, fixed, [[0, 3]], n);
      assert.ok(lounge);
      if (fixed) assert.ok(Math.abs(height / width - ratio) < 0.03, `${n}人 ${height / width}`);
      for (const s of stations) assert.ok(s.x >= lounge.x + lounge.width && s.width >= 100 && s.x + s.width <= width, `${n}人`);
      const spots = loungeSpots(lounge, n);
      assert.equal(spots.length, n);
      for (const [i, p] of spots.entries()) {
        assert.ok(p.x - 21 > lounge.x && p.x + 21 < lounge.x + lounge.width && p.y - 34 >= lounge.y + WALL - 2 && p.y + 6 <= lounge.y + lounge.height, `${n}人 ${p.x},${p.y}`);
        for (const q of spots.slice(i + 1)) assert.ok(p.x !== q.x || Math.abs(p.y - q.y) >= 40, `${n}人`);
        assert.equal(statusAt(stations, p.x, p.y), null);
      }
    }
});

test('pastime は、ゲーム・コーヒー・眺めるをくり返し、席ごとにずれる', () => {
  assert.deepEqual([0, 10_000, 15_000, 18_000].map((t) => pastime(t, 0)), ['game', 'coffee', 'watch', 'game']);
  assert.notEqual(pastime(0, 0), pastime(0, 2));
});
