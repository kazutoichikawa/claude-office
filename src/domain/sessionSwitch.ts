/** 次に選ぶ ID。何も選んでいなければ、下へは先頭・上へは最後。端まで行ったら反対の端に回る。一覧が空なら null */
export function nextSelection(ids: string[], current: string | null, step: 1 | -1): string | null {
  if (ids.length === 0) return null;
  const i = current === null ? -1 : ids.indexOf(current);
  if (i < 0) return step === 1 ? ids[0] : ids[ids.length - 1];
  return ids[(i + step + ids.length) % ids.length];
}
