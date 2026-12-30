import { test } from 'node:test';
import assert from 'node:assert/strict';
import { botRows, smileRows, type Outfit } from '@/game/world/sprites';

test('smileRows は、どの服装でも ^ ^ の目で正面を向き、大きさは変わらない', () => {
  const outfits: Outfit[] = ['plain', 'code', 'work', 'robot', 'jira-plain', 'jira-code', 'jira-work+hat', 'jira-robot+crown', 'jira-code+hat'];
  for (const outfit of outfits) {
    const rows = smileRows(outfit);
    assert.equal(rows.length, botRows(outfit).length);
    const eye = rows.findIndex((r) => r.includes('pkppppkp'));
    assert.ok(eye > 0 && rows[eye + 1].includes('kpkppkpk'), outfit);
    for (const r of rows.slice(eye, eye + 2)) assert.equal([...r].reverse().join(''), r, outfit); // 左右対称＝正面
  }
});
