import type { Check } from '@/domain/rules';
import type { Session } from '@/domain/types';

/** 並び替えた順（sortOrder）に並べる。並び替えていないものは、元の順のまま最後に続ける */
export function inSessionOrder<T>(list: T[], orderOf: (item: T) => number | undefined): T[] {
  const at = (item: T) => orderOf(item) ?? Number.MAX_SAFE_INTEGER;
  return [...list].sort((a, b) => at(a) - at(b));
}

/** id を、over のすぐ前（after ならすぐ後ろ）へ動かした並び。位置が変わらなければ null */
export function movedTo(ids: string[], id: string, over: string, after: boolean): string[] | null {
  const rest = ids.filter((x) => x !== id);
  const at = rest.indexOf(over);
  if (at < 0 || rest.length === ids.length) return null;
  const cut = at + (after ? 1 : 0);
  const next = [...rest.slice(0, cut), id, ...rest.slice(cut)];
  return next.every((x, i) => x === ids[i]) ? null : next;
}

/** 並び替えの入力：同じ部署（または未配属）にいるセッションの ID を、新しい順に */
export function validateSessionOrder(raw: unknown, sessions: Pick<Session, 'id' | 'departmentId'>[]): Check<string[]> {
  const bad: Check<string[]> = { ok: false, error: 'セッションの並び順が正しくありません。画面を読み込み直してください' };
  if (!Array.isArray(raw) || !raw.length || new Set(raw).size !== raw.length) return bad;
  const places = new Map(sessions.map((s) => [s.id, s.departmentId]));
  const place = places.get(raw[0]);
  if (place === undefined || !raw.every((id) => places.get(id) === place)) return bad;
  return { ok: true, value: raw };
}
