/** 12px 幅のドット絵。'.' は透明、それ以外は PAL のキー */
export const K = '#141824';

const BODY = ['...kPPPPk...', '..kPPPPPPk..', '..kPPPPPPk..', '..kPPPPPPk..'];

/** 正面を向いた頭 */
const HEAD = ['...kkkkkk...', '..kppppppk..', '.kppppppppk.', '.kpwwppwwpk.', '.kpwkppwkpk.', '.kppppppppk.', '..kppppppk..'];

/** 色を暗くする（胴体の影色に使う） */
export function shade(hex: string, f = 0.65): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.round(v * f).toString(16).padStart(2, '0');
  return `#${c((n >> 16) & 255)}${c((n >> 8) & 255)}${c(n & 255)}`;
}

/** 慌てて赤くなった体の色（どの色でも赤く見えるよう、赤に寄せる） */
export function flushed(color: string): string {
  const mix = (i: number, red: number) => Math.round(parseInt(color.slice(i, i + 2), 16) * 0.3 + red * 0.7).toString(16).padStart(2, '0');
  return `#${mix(1, 0xe8)}${mix(3, 0x40)}${mix(5, 0x3a)}`;
}

/** Claude の体の色から、ドット絵のパレット（頭=色、胴体=暗い色）を作る */
export const botPalette = (color: string): Record<string, string> => ({ ...OUTFIT_PAL, k: K, p: color, P: shade(color), w: '#ffffff' });

export const SPRITE_W = 12;

/**
 * 服装。plain=そのまま / code=サングラス＋ヘッドホン（Claude Code）/ work=作業着（Cowork）/ robot=Claude 型のロボット（スケジュールのタスク）
 */
type BaseOutfit = 'plain' | 'code' | 'work' | 'robot';
/** jira- が付くと、Jira のチケットの担当。頭は種類のまま、胴体が青い服（胸に白いひし形）になる */
type Clothes = BaseOutfit | `jira-${BaseOutfit}`;
/** かぶりもの。crown=王冠（エピック）/ hat=帽子（タスク）。サブタスクは何もかぶらず、体が小さい */
export type Hat = 'crown' | 'hat';
/** 階層のしるし。mini=小さい体（サブタスク） */
export type Mark = Hat | 'mini';
export type Outfit = Clothes | `${Clothes}+${Mark}`;

/** Jira のチケットの色（担当のセッションがまだ無い Claude の体の色にも使う） */
export const JIRA_BLUE = '#4c9aff';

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

/** ロボットの頭（正面）。Claude の丸い顔と目のまま、アンテナ（a=灯 m=金属）と耳のボルト（M=暗い金属）を付ける */
const HEAD_ROBOT = [
  '.....aa.....',
  '.....mm.....',
  '...kkkkkk...',
  '..kppppppk..',
  '.kppppppppk.',
  'MkpwwppwwpkM',
  'MkpwkppwkpkM',
  '.kppppppppk.',
  '..kppppppk..',
];

/** ロボットの胴体（金属。胸に灯） */
const BODY_ROBOT = ['...kmmmmk...', '..kmmmmmmk..', '..kmmaammk..', '..kMMMMMMk..'];

/** Jira の胴体（J=青い服 w=ひし形）。作業着には反射ラインを残す */
const BODY_JIRA = ['...kJJJJk...', '..kJJwwJJk..', '..kJwwwwJk..', '..kJJwwJJk..'];
const BODY_JIRA_WORK = ['...kJJJJk...', '..kJJwwJJk..', '..kywwwwyk..', '..kJJwwJJk..'];

/** 頭の上に足す行。王冠（Y=金 R=宝石 O=縁）と、つばの広い帽子（h=布 H=リボン） */
const HATS: Record<Hat, string[]> = {
  crown: ['..Y..YY..Y..', '..YY.YY.YY..', '..YYYRRYYY..', '..OOOOOOOO..'],
  hat: ['....hhhh....', '...hhhhhh...', '...HHHHHH...', '.hhhhhhhhhh.'],
};

/** 小さい体（サブタスク）。頭5行＋胴体2行。目は2列目からの6マス */
const MINI_HEAD = ['...kkkkkk...', '..kppppppk..', '..kwwppwwk..', '..kwkppwkk..', '..kppppppk..'];
const MINI_HEADS: Record<BaseOutfit, string[]> = {
  plain: MINI_HEAD,
  work: MINI_HEAD,
  code: ['...eeeeee...', '..kppppppk..', '.ckggggggkc.', '.ckggppggkc.', '..kppppppk..'],
  robot: ['.....aa.....', ...MINI_HEAD.slice(0, 2), '.MkwwppwwkM.', '.MkwkppwkkM.', MINI_HEAD[4]],
};
const MINI_BODIES: Record<BaseOutfit, string[]> = {
  plain: ['...kPPPPk...', '...kPPPPk...'],
  code: ['...kPPPPk...', '...kPPPPk...'],
  work: ['...kuuuuk...', '...kyyyyk...'],
  robot: ['...kmmmmk...', '...kmaamk...'],
};
const MINI_JIRA = ['...kJJJJk...', '...kJwwJk...'];
const MINI_JIRA_WORK = ['...kJJJJk...', '...kywwyk...'];
/** 小さい体の笑顔（とじた目）。サングラスはおでこに上げる */
const miniSmile = (row: string) => row.replace('kwwppwwk', 'kppppppk').replace('kwkppwkk', 'kkkppkkk');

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
  J: '#0b57d0',
  Y: '#ffd84d',
  O: '#d99a1c',
  R: '#ff5d5d',
  h: '#a9713a',
  H: '#5b3716',
};
const HEADS: Record<BaseOutfit, string[]> = { plain: HEAD, code: HEAD_CODE, work: HEAD, robot: HEAD_ROBOT };
const BODIES: Record<BaseOutfit, string[]> = { plain: BODY, code: BODY, work: BODY_WORK, robot: BODY_ROBOT };

function parts(outfit: Outfit): { jira: boolean; base: BaseOutfit; hat: string[]; mini: boolean } {
  const [clothes, mark] = outfit.split('+') as [Clothes, Mark?];
  const jira = clothes.startsWith('jira-');
  const mini = mark === 'mini';
  return { jira, base: (jira ? clothes.slice('jira-'.length) : clothes) as BaseOutfit, hat: mark && !mini ? HATS[mark as Hat] : [], mini };
}
export const isMini = (outfit: Outfit): boolean => parts(outfit).mini;

export function botRows(outfit: Outfit = 'plain'): string[] {
  const { jira, base, hat, mini } = parts(outfit);
  if (mini) return MINI_HEADS[base].concat(jira ? (base === 'work' ? MINI_JIRA_WORK : MINI_JIRA) : MINI_BODIES[base]);
  return hat.concat(HEADS[base], jira ? (base === 'work' ? BODY_JIRA_WORK : BODY_JIRA) : BODIES[base]);
}
/** 笑顔の目（^ ^）。画面の下を歩くペット（mac/sprite.swift の smile）と同じ形。口は描かない */
const SMILE_EYES = ['pkppppkp', 'kpkppkpk'];
export function smileRows(outfit: Outfit): string[] {
  if (isMini(outfit)) {
    const small = botRows(outfit);
    if (parts(outfit).base === 'code') small.splice(1, 3, '..kggggggk..', '.ckppppppkc.', '.ckkkppkkkc.');
    return small.map(miniSmile);
  }
  const rows = botRows(outfit).map((r) => r.replace('pwwppwwp', SMILE_EYES[0]).replace('pwkppwkp', SMILE_EYES[1]));
  // サングラスはおでこに上げて、目を見せる
  const { base, hat } = parts(outfit);
  if (base === 'code') rows.splice(hat.length + 2, 3, HEAD_CODE[3], `ce${SMILE_EYES[0]}ec`, `ce${SMILE_EYES[1]}ec`);
  return rows;
}
export const botTexKey = (color: string, outfit: Outfit = 'plain', smile = false) => `bot:${color}:${outfit}${smile ? ':smile' : ''}`;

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
