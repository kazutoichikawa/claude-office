/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { floorColumns, planRooms, splitHeights } from '@/domain/floorPlan';

test('floorColumns は枠の幅でカラムの数を決め、境目では今の数を保つ', () => {
  assert.equal(floorColumns(300, 2), 2);
  assert.equal(floorColumns(375, 2), 3);
  assert.equal(floorColumns(360, 3), 3);
  assert.equal(floorColumns(360, 2), 2);
  assert.equal(floorColumns(340, 3), 2);
  assert.equal(floorColumns(5000, 2), 8);
});

test('planRooms は人数の多い部署に多くのカラムを使い、余りも埋める', () => {
  assert.deepEqual(planRooms([6, 5, 1], 4), { cols: 4, rooms: [{ col: 0, row: 0, span: 2 }, { col: 2, row: 0, span: 1 }, { col: 3, row: 0, span: 1 }] });
  // 3カラムだと2段目が2つ余るので、余りの出ない2カラムにする
  assert.deepEqual(planRooms([6, 5, 1], 3), { cols: 2, rooms: [{ col: 0, row: 0, span: 2 }, { col: 0, row: 1, span: 1 }, { col: 1, row: 1, span: 1 }] });
  assert.deepEqual(planRooms([11, 5], 3).rooms.map((r) => r.span), [3, 3]);
  assert.deepEqual(planRooms([6, 5, 1], 7).rooms.map((r) => r.span), [2, 1, 1]);
  assert.deepEqual(planRooms([10], 2), { cols: 2, rooms: [{ col: 0, row: 0, span: 2 }] });
  assert.deepEqual(planRooms([], 3), { cols: 2, rooms: [] });
});

test('planRooms は、どの部署も重ねず、はみ出さず、並び順のまま置く', () => {
  for (let columns = 2; columns <= 8; columns++)
    for (let n = 1; n <= 12; n++) {
      const { cols, rooms } = planRooms(Array.from({ length: n }, (_, i) => (i * 7) % 11), columns);
      assert.equal(rooms.length, n);
      for (let row = 0; row <= rooms[n - 1].row; row++) {
        const line = rooms.filter((r) => r.row === row);
        let col = 0;
        for (const r of line) {
          assert.equal(r.col, col);
          col += r.span;
        }
        assert.equal(col, cols);
      }
    }
});

test('splitHeights は、2つの枠で画面の高さを使い切り、どちらも下限より小さくしない', () => {
  assert.deepEqual(splitHeights(null, 800, 500), { office: 300, list: null });
  assert.deepEqual(splitHeights(null, 800, 900), { office: 0, list: null });
  assert.deepEqual(splitHeights(400, 800, 500), { office: 400, list: 400 });
  assert.deepEqual(splitHeights(10, 800, 500), { office: 210, list: 590 });
  assert.deepEqual(splitHeights(5000, 800, 500), { office: 680, list: 120 });
  assert.deepEqual(splitHeights(400, 200, 500), { office: 210, list: 120 });
});
