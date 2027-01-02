import { test } from 'node:test';
import assert from 'node:assert/strict';
import { botRows, smileRows, type Outfit } from '@/game/world/sprites';

test('smileRows は、どの服装でも ^ ^ の目で正面を向き、大きさは変わらない', () => {
  const outfits: Outfit[] = ['plain', 'code', 'robot', 'jira-plain', 'jira-code', 'jira-robot+crown', 'jira-code+crown'];
  for (const outfit of outfits) {
    const rows = smileRows(outfit);
    assert.equal(rows.length, botRows(outfit).length);
    const eye = rows.findIndex((r) => r.includes('pkppppkp'));
    assert.ok(eye > 0 && rows[eye + 1].includes('kpkppkpk'), outfit);
    for (const r of rows.slice(eye, eye + 2)) assert.equal([...r].reverse().join(''), r, outfit); // 左右対称＝正面
  }
});

test('小さい体（mini）は、ふつうの体より小さく、笑顔でも大きさは変わらない', () => {
  for (const outfit of ['jira-plain', 'jira-code', 'jira-glasses', 'jira-robot', 'jira-robot-glasses'] as const) {
    const small = botRows(`${outfit}+mini`);
    assert.ok(small.length < botRows(outfit).length);
    for (const rows of [small, smileRows(`${outfit}+mini`)]) {
      assert.equal(rows.length, small.length);
      for (const r of rows) assert.equal(r.length, 12, `${outfit} ${r}`);
    }
    assert.ok(smileRows(`${outfit}+mini`).some((r) => r.includes('kkkppkkk')), outfit);
  }
});

test('メガネは、体の色も胴体も変えずに目のまわりを囲み、笑顔でもかけたまま', () => {
  for (const [glasses, bare] of [['glasses', 'plain'], ['robot-glasses', 'robot'], ['jira-glasses+crown', 'jira-plain+crown'], ['jira-robot-glasses+mini', 'jira-robot+mini']] as const) {
    const rows = botRows(glasses);
    assert.deepEqual(rows.map((r) => r.replaceAll('e', 'p')), botRows(bare).map((r) => r.replaceAll('e', 'p')));
    for (const look of [rows, smileRows(glasses)]) assert.ok(look.filter((r) => r.includes('ee')).length >= (glasses.endsWith('mini') ? 1 : 3), glasses);
    assert.notDeepEqual(smileRows(glasses), rows);
  }
});
