/** 吹き出しの中の印のドット絵。画面の下を歩く Claude くん（mac/sprite.swift の Glyph）と同じ絵 */
const MARKS: Record<string, string[]> = {
  '🙋': ['s...bbb..', 's..bbbbb.', 's..bkskb.', 'ss..sss..', '.tttttt..', '..tttttt.', '...ttttt.', '...ttttt.'],
  '❓': ['.rrrr.', 'rr..rr', '....rr', '...rr.', '..rr..', '..rr..', '......', '..rr..', '..rr..'],
  // 細い絵なので、吹き出しが縦長にならないように低くする（Claude くんの吹き出しは大きさが決まっているので、元の高さのまま）
  '❗': ['rr', 'rr', 'rr', '..', 'rr'],
};
/** r は吹き出しの文字色（赤い吹き出しでは白） */
const COLORS: Record<string, string> = { r: 'currentColor', b: '#5a3a28', s: '#f6b77c', t: '#2f9e8f', k: '#141824' };
const NS = 'http://www.w3.org/2000/svg';

/** 絵文字に当たるドット絵の SVG。大きさは CSS の --g（1マスの px）で決まる。絵が無ければ絵文字のまま */
export function pixelMark(emoji: string): Node {
  const rows = MARKS[emoji];
  if (!rows) return document.createTextNode(emoji);
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${rows[0].length} ${rows.length}`);
  svg.setAttribute('shape-rendering', 'crispEdges');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.width = `calc(${rows[0].length} * var(--g))`;
  svg.style.height = `calc(${rows.length} * var(--g))`;
  for (const [c, color] of Object.entries(COLORS)) {
    const d = rows.flatMap((row, y) => [...row].flatMap((v, x) => (v === c ? [`M${x} ${y}h1v1h-1z`] : []))).join('');
    if (!d) continue;
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill', color);
    svg.append(path);
  }
  return svg;
}
