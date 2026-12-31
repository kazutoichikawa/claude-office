/** 部屋1カラムの幅の下限（画面の px） */
const COLUMN_PX = 125;
/** 境目の幅で行ったり来たりしないよう、カラムを減らすのは、これだけ余計に狭くなってから */
const KEEP_PX = 30;
/** 1カラムに入れる人数。少ないと部屋が増えて、Claude が小さく映る（部署の定員10人で2カラム） */
const PEOPLE_PER_COLUMN = 5;

const fit = (width: number) => Math.max(2, Math.min(8, Math.floor(width / COLUMN_PX)));

/** フロアの枠の幅（px）に入るカラムの最大の数。current は今の数 */
export const floorColumns = (width: number, current: number): number => (current > fit(width) && current <= fit(width + KEEP_PX) ? current : fit(width));

export interface RoomPlace {
  col: number;
  row: number;
  /** 使うカラムの数 */
  span: number;
}

/** その人数の部屋が使うカラムの数 */
export const columnsFor = (people: number): number => Math.max(1, Math.ceil(people / PEOPLE_PER_COLUMN));

/** need の部屋を cols カラムに並び順のまま詰めたとき、段の右に余るカラムの合計 */
function wasteOf(need: number[], cols: number): number {
  let waste = 0;
  let left = cols;
  for (const n of need) {
    const span = Math.min(cols, n);
    if (span > left) {
      waste += left;
      left = cols;
    }
    left -= span;
  }
  return waste + left;
}

/**
 * 部署（並び順）ごとの人数から、部屋が使うカラムの数と位置を決める。
 * 人数の分だけカラムを使い、並び順のまま左上から詰める。段の右が余ったら、混んでいる部屋から順に広げて埋める。
 * 1人の部屋が段いっぱいに広がったりしないよう、カラムの数は、最大（columns）の3/4までのあいだで、余りがいちばん少ないものを選ぶ（exact なら、選ばずに columns で並べる）。
 */
export function planRooms(counts: number[], columns: number, exact = false): { cols: number; rooms: RoomPlace[] } {
  const need = counts.map(columnsFor);
  const total = need.reduce((a, b) => a + b, 0);
  const max = Math.min(columns, Math.max(2, total));
  let best = { cols: max, waste: Number.POSITIVE_INFINITY };
  // いちばん人数の多い部屋が入る数よりは減らさない
  const min = exact ? max : Math.min(max, Math.max(2, Math.floor(columns * 0.75), ...need));
  for (let c = max; c >= min; c--) {
    const waste = wasteOf(need, c);
    if (waste < best.waste) best = { cols: c, waste };
  }
  const { cols } = best;
  const rooms: RoomPlace[] = [];
  let line: { span: number; count: number }[] = [];
  let row = 0;
  const flush = () => {
    let left = cols - line.reduce((a, r) => a + r.span, 0);
    for (; left > 0; left--) line.reduce((a, b) => (b.count / b.span > a.count / a.span ? b : a)).span++;
    let col = 0;
    for (const { span } of line) {
      rooms.push({ col, row, span });
      col += span;
    }
    line = [];
    row++;
  };
  for (const [i, count] of counts.entries()) {
    const span = Math.min(cols, need[i]);
    if (line.length && line.reduce((a, r) => a + r.span, 0) + span > cols) flush();
    line.push({ span, count });
  }
  if (line.length) flush();
  return { cols, rooms };
}

/** オフィスと一覧の高さの下限（px）。オフィスは、これより低いと部署名の看板が本棚に重なる */
const OFFICE_MIN = 210;
const LIST_MIN = 120;

/**
 * オフィスと一覧の高さの分け方。free は、画面の高さのうち2つの枠に使える分、list は一覧の中身がすべて入る高さ（いずれも px）。
 * - 決めていない（office=null）：一覧は中身の高さ。余白が残らないよう、オフィスは残りの高さ以上にする
 * - 決めた：オフィスはその高さちょうど、一覧は残り全部。どちらも下限より小さくはしない
 */
export function splitHeights(office: number | null, free: number, list: number): { office: number; list: number | null } {
  if (office === null) return { office: Math.max(0, Math.floor(free - list)), list: null };
  const height = Math.round(Math.max(OFFICE_MIN, Math.min(office, free - LIST_MIN)));
  return { office: height, list: Math.max(LIST_MIN, Math.floor(free - height)) };
}
