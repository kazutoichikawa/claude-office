/** 12px 幅のドット絵。'.' は透明、それ以外は PAL のキー */
export const K = '#141824';

const BODY = ['...kPPPPk...', '..kPPPPPPk..', '..kPPPPPPk..', '..kPPPPPPk..'];

/** 正面を向いた頭（Claude は机で手前を向いて座る） */
const HEAD = ['...kkkkkk...', '..kppppppk..', '.kppppppppk.', '.kpwwppwwpk.', '.kpwkppwkpk.', '.kppppppppk.', '..kppppppk..'];

/** 色を暗くする（胴体・腕の影色に使う） */
export function shade(hex: string, f = 0.65): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.round(v * f).toString(16).padStart(2, '0');
  return `#${c((n >> 16) & 255)}${c((n >> 8) & 255)}${c(n & 255)}`;
}

/** Claude の体の色から、ドット絵のパレット（頭=色、胴体=暗い色）を作る */
export const botPalette = (color: string): Record<string, string> => ({ ...OUTFIT_PAL, k: K, p: color, P: shade(color), w: '#ffffff' });

/** 腕（暗い色）と手（体の色）の色 */
export const armColor = (color: string) => parseInt(shade(color).slice(1), 16);
export const handColor = (color: string) => parseInt(color.slice(1), 16);

export const SPRITE_W = 12;

/**
 * 服装。plain=そのまま / code=サングラス＋ヘッドホン（Claude Code）/ work=作業着（Cowork）/ robot=ロボット（スケジュールのタスク）
 */
export type Outfit = 'plain' | 'code' | 'work' | 'robot';

/** サングラス＋ヘッドホンの頭（正面）。e=ヘッドバンド c=イヤーカップ g=レンズ */
const HEAD_CODE = [
  '..eeeeeeee..',
  '.ekppppppke.',
  'ceppppppppec',
  'ceggggggggec',
  'cepggppggpec',
  '.kppppppppk.',
  '..kppppppk..',
];

/** 作業着の胴体。u=作業着 y=反射ライン */
const BODY_WORK = ['...kuuuuk...', '..kuuuuuuk..', '..kyyyyyyk..', '..kuuuuuuk..'];

/** ロボットの頭（正面）。a=アンテナの灯 m=金属 v=目の光 M=暗い金属（口のグリル） */
const HEAD_ROBOT = [
  '.....a......',
  '.....k......',
  '..kkkkkkkk..',
  '.kmmmmmmmmk.',
  '.kmvvmmvvmk.',
  '.kmmMMMMmmk.',
  '..kkkkkkkk..',
];

/** ロボットの胴体（胸のランプは体の色） */
const BODY_ROBOT = ['...kMMMMk...', '..kmmmmmmk..', '..kmpMMpmk..', '..kmmmmmmk..'];

/** 装飾の色 */
const OUTFIT_PAL: Record<string, string> = {
  e: '#2b3040',
  c: '#ff6b6b',
  g: K,
  u: '#3d5a80',
  y: '#f2b84b',
  a: '#ff5d5d',
  m: '#b8c2d6',
  M: '#7d879c',
  v: '#6ff3ff',
};
/** 作業着の腕の色 */
export const WORK_ARM = 0x3d5a80;
/** ロボットの腕・手の色 */
export const ROBOT_ARM = 0x7d879c;
export const ROBOT_HAND = 0xb8c2d6;

const HEADS: Record<Outfit, string[]> = { plain: HEAD, code: HEAD_CODE, work: HEAD, robot: HEAD_ROBOT };
const BODIES: Record<Outfit, string[]> = { plain: BODY, code: BODY, work: BODY_WORK, robot: BODY_ROBOT };

export const botRows = (outfit: Outfit = 'plain'): string[] => HEADS[outfit].concat(BODIES[outfit]);
export const botTexKey = (color: string, outfit: Outfit = 'plain') => `bot:${color}:${outfit}`;

export function paintRows(
  g: CanvasRenderingContext2D,
  rows: string[],
  x: number,
  y: number,
  pal: Record<string, string>,
): void {
  rows.forEach((r, j) => {
    for (let i = 0; i < SPRITE_W; i++) {
      const col = r[i] !== '.' ? pal[r[i]] : undefined;
      if (col) {
        g.fillStyle = col;
        g.fillRect(x + i, y + j, 1, 1);
      }
    }
  });
}
