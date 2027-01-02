import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BELT, commandAt, computeFactory, crewSpots, exitArea, exitOf, laneFloor, laneShapes, LOCAL_TIER, stationAt, statusAt, WALL, type CrewPlace, type JobKind, type Lane } from '@/game/world/factoryLayout';

type Box = Omit<Lane, 'key'>;
const epic = (key: string): CrewPlace => ({ kind: 'lounge', tier: 0, lane: key, key, above: null });
const task = (key: string, lane: string, kind: JobKind = 'todo'): CrewPlace => ({ kind, tier: 1, lane, key, above: lane || null });
const sub = (key: string, above: string, lane: string, kind: JobKind = 'todo'): CrewPlace => ({ kind, tier: 2, lane, key, above });
const local = (kind: JobKind = 'todo'): CrewPlace => ({ kind, tier: LOCAL_TIER, lane: '', key: '', above: null });
/** 2つの班と、エピックの無い人。B-2 の子は、別の持ち場にいる */
const CROWD = [local('review'), epic('A'), task('A-1', 'A'), sub('A-2', 'A-1', 'A'), sub('A-3', 'A-1', 'A'), sub('A-4', 'A-1', 'A'), task('A-5', 'A', 'doing'), epic('B'), task('B-2', 'B', 'doing'), sub('B-3', 'B-2', 'B', 'review'), local(), local()];
const place = (ratio: number, fixed: boolean, crew: CrewPlace[]) => {
  const world = computeFactory(ratio, fixed, laneShapes(crew));
  const spots = crewSpots(world, crew).map((p) => p ?? assert.fail('立ち位置が無い'));
  return { world, spots };
};
const inside = (b: { x: number; y: number; width: number; height: number }, p: { x: number; y: number }) => p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height;

test('computeFactory は、横長の枠では横に、縦長の枠では縦に並べ、決めた枠にはちょうど収める', () => {
  assert.equal(computeFactory(0, false).cols, 3);
  assert.equal(computeFactory(0.3, true).cols, 3);
  assert.equal(computeFactory(1.6, true).cols, 1);
  for (const ratio of [0.2, 0.36, 0.7, 1.4]) {
    const w = computeFactory(ratio, true, laneShapes(CROWD));
    assert.ok(Math.abs(w.height / w.width - ratio) < 0.03, `${ratio} → ${w.height / w.width}`);
    assert.deepEqual(w.stations?.map((s) => s.kind), ['todo', 'doing', 'review']);
  }
});

test('crewSpots は、横でも縦でも、自分の班の帯と持ち場の中に、重ならないよう立たせる', () => {
  for (const [ratio, fixed, cols] of [[0, false, 3], [0.36, true, 3], [2, true, 1]] as const) {
    const { world, spots } = place(ratio, fixed, CROWD);
    assert.equal(world.cols, cols);
    assert.deepEqual(world.lanes?.map((l) => l.key), ['A', 'B', '']); // エピックの無い班は最後
    // 帯のあいだは、区切りのベルトコンベアの分だけ空ける
    const [first, second] = world.lanes ?? [];
    assert.ok(cols === 3 ? second.y - first.y - first.height >= 23 : second.x - first.x - first.width >= 17);
    for (const [i, c] of CROWD.entries()) {
      const room = c.kind === 'lounge' ? world.lounge : world.stations?.find((s) => s.kind === c.kind);
      const lane: Lane | undefined = world.lanes?.find((l) => l.key === c.lane);
      assert.ok(room && lane);
      const floor: Box = laneFloor(world, lane, room);
      assert.ok(inside(floor, spots[i]) && spots[i].y > room.y + WALL && spots[i].y < room.y + room.height - (c.kind === 'lounge' ? 0 : BELT), `${ratio} ${c.key}`);
      for (const [k, q] of spots.entries()) if (k > i) assert.ok(Math.abs(q.x - spots[i].x) >= 30 || Math.abs(q.y - spots[i].y) >= 20, `${ratio} ${c.key}-${CROWD[k].key}`);
      assert.equal(statusAt(world.stations ?? [], spots[i].x, spots[i].y), c.kind === 'lounge' ? null : c.kind);
    }
  }
});

test('statusAt は、落とした持ち場のステータスを返し、出荷口の付近なら完了にする', () => {
  for (const ratio of [0.3, 1.1]) {
    const { stations = [], width } = computeFactory(ratio, true);
    for (const s of stations) assert.equal(statusAt(stations, s.x + 20, s.y + s.height / 2), s.kind);
    const exit = exitOf(stations);
    assert.equal(statusAt(stations, exit.x, exit.y), 'done');
    assert.equal(stationAt(stations, exit.x, exit.y), 'review'); // ダブルクリックで作るときは、完了にしない
    assert.equal(statusAt(stations, exit.x, exit.y + 40), 'review');
    assert.equal(statusAt(stations, width + 5, 50), null);
    // レビュー中で立っている Claude の足元は、出荷口の付近に入らない
    for (const n of [1, 3, 9]) {
      const { world, spots } = place(ratio, true, Array.from({ length: n }, () => local('review')));
      const area = exitArea(world.stations ?? []);
      for (const p of spots) assert.ok(p.y > area.y + area.height, `${n}人`);
    }
  }
});

test('crewSpots は、サブタスクを親のすぐ手前に並べ、親が別の持ち場なら、同じ班の帯の手前に置く', () => {
  const { spots } = place(0, false, CROWD);
  const at = (key: string) => spots[CROWD.findIndex((c) => c.key === key)];
  for (const key of ['A-2', 'A-3', 'A-4']) assert.ok(at(key).y > at('A-1').y && Math.abs(at(key).x - at('A-1').x) <= 20, key);
  assert.equal(at('A-2').y, at('A-3').y);
  assert.ok(at('A-4').y > at('A-2').y);
  assert.ok(at('B-3').y > at('B-2').y && at('B-3').x > at('B-2').x);
});

test('crewSpots は、配置にまだ無い班の人を飛ばす', () => {
  assert.deepEqual(crewSpots(computeFactory(0, false), [task('A-1', 'A')]), [null]);
});

test('エピックがいるときだけ監督室を足し、班が増えても枠に収める', () => {
  assert.equal(place(0, false, [task('X-1', '')]).world.lounge, undefined);
  for (const n of [1, 5, 9]) {
    const crew = Array.from({ length: n }, (_, i) => [epic(`E${i}`), task(`E${i}-1`, `E${i}`)]).flat();
    const { world, spots } = place(0.36, true, crew);
    assert.ok(world.lounge && Math.abs(world.height / world.width - 0.36) < 0.03, `${n}班`);
    assert.equal(world.lanes?.length, n);
    for (const p of spots) assert.ok(inside({ x: 0, y: 0, width: world.width, height: world.height }, p));
  }
});

test('commandAt は、指示棒・メガホン・確認をくり返し、席ごとにずれる', () => {
  assert.deepEqual([0, 10_000, 15_000, 18_000].map((t) => commandAt(t, 0)), ['point', 'call', 'check', 'point']);
  assert.notEqual(commandAt(0, 0), commandAt(0, 2));
});
