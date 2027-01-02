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
 * 服装。plain=そのまま / code=サングラス＋ヘッドホン（Claude Code）/ glasses=メガネ（Cowork）/ robot=Claude 型のロボット（スケジュールのタスク）/ robot-glasses=メガネをかけたロボット（Cowork で動くスケジュールのタスク）
 */
type BaseOutfit = 'plain' | 'code' | 'glasses' | 'robot' | 'robot-glasses';
/** jira- が付くと、Jira のチケットの担当。頭は種類のまま、胴体が青い服（胸に白いひし形）になる */
type Clothes = BaseOutfit | `jira-${BaseOutfit}`;
/** 階層のしるし。crown=王冠（エピック）/ mini=小さい体（サブタスク）。タスクにはしるしを付けない */
export type Mark = 'crown' | 'mini';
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

/** 頭にメガネをかける（e=フレーム）。レンズは目のまわりを囲むので、目はそのまま見える。小さい体は顔がつぶれないよう、上下のフレームを省く */
function withGlasses(head: string[]): string[] {
  const eye = head.findIndex((r) => r.includes('wwppww'));
  const mini = head[eye].includes('kwwppwwk');
  return head.map((r, i) => {
    if (!mini && (i === eye - 1 || i === eye + 2)) return `${r.slice(0, 3)}ee${r.slice(5, 7)}ee${r.slice(9)}`;
    return i === eye ? r.replace('pwwppwwp', 'ewweewwe').replace('kwwppwwk', 'kwweewwk') : r.replace('pwkppwkp', 'ewkeewke');
  });
}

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

/** Jira の胴体（J=青い服 w=ひし形） */
const BODY_JIRA = ['...kJJJJk...', '..kJJwwJJk..', '..kJwwwwJk..', '..kJJwwJJk..'];

/** 頭の上に足す王冠の行（Y=金 R=宝石 O=縁） */
const CROWN = ['..Y..YY..Y..', '..YY.YY.YY..', '..YYYRRYYY..', '..OOOOOOOO..'];

/** 小さい体（サブタスク）。頭5行＋胴体2行。目は2列目からの6マス */
const MINI_HEAD = ['...kkkkkk...', '..kppppppk..', '..kwwppwwk..', '..kwkppwkk..', '..kppppppk..'];
const MINI_ROBOT = ['.....aa.....', ...MINI_HEAD.slice(0, 2), '.MkwwppwwkM.', '.MkwkppwkkM.', MINI_HEAD[4]];
const MINI_HEADS: Record<BaseOutfit, string[]> = {
  plain: MINI_HEAD,
  glasses: withGlasses(MINI_HEAD),
  code: ['...eeeeee...', '..kppppppk..', '.ckggggggkc.', '.ckggppggkc.', '..kppppppk..'],
  robot: MINI_ROBOT,
  'robot-glasses': withGlasses(MINI_ROBOT),
};
const MINI_BODY = ['...kPPPPk...', '...kPPPPk...'];
const MINI_BODY_ROBOT = ['...kmmmmk...', '...kmaamk...'];
const MINI_BODIES: Record<BaseOutfit, string[]> = { plain: MINI_BODY, code: MINI_BODY, glasses: MINI_BODY, robot: MINI_BODY_ROBOT, 'robot-glasses': MINI_BODY_ROBOT };
const MINI_JIRA = ['...kJJJJk...', '...kJwwJk...'];
/** 小さい体の笑顔（とじた目）。サングラスはおでこに上げる */
const miniSmile = (row: string) => row.replace('kwweewwk', 'kppeeppk').replace('kwwppwwk', 'kppppppk').replace('kwkppwkk', 'kkkppkkk');

/** 装飾の色 */
const OUTFIT_PAL: Record<string, string> = {
  e: '#2b3040',
  c: '#ff6b6b',
  g: K,
  a: '#ff5d5d',
  m: '#b8c2d6',
  M: '#7d879c',
  J: '#0b57d0',
  Y: '#ffd84d',
  O: '#d99a1c',
  R: '#ff5d5d',
};
const HEADS: Record<BaseOutfit, string[]> = { plain: HEAD, code: HEAD_CODE, glasses: withGlasses(HEAD), robot: HEAD_ROBOT, 'robot-glasses': withGlasses(HEAD_ROBOT) };
const BODIES: Record<BaseOutfit, string[]> = { plain: BODY, code: BODY, glasses: BODY, robot: BODY_ROBOT, 'robot-glasses': BODY_ROBOT };

function parts(outfit: Outfit): { jira: boolean; base: BaseOutfit; crown: string[]; mini: boolean } {
  const [clothes, mark] = outfit.split('+') as [Clothes, Mark?];
  const jira = clothes.startsWith('jira-');
  return { jira, base: (jira ? clothes.slice('jira-'.length) : clothes) as BaseOutfit, crown: mark === 'crown' ? CROWN : [], mini: mark === 'mini' };
}
export const isMini = (outfit: Outfit): boolean => parts(outfit).mini;

export function botRows(outfit: Outfit = 'plain'): string[] {
  const { jira, base, crown, mini } = parts(outfit);
  if (mini) return MINI_HEADS[base].concat(jira ? MINI_JIRA : MINI_BODIES[base]);
  return crown.concat(HEADS[base], jira ? BODY_JIRA : BODIES[base]);
}
/** 笑顔の目（^ ^）。画面の下を歩くペット（mac/sprite.swift の smile）と同じ形。口は描かない */
const SMILE_EYES = ['pkppppkp', 'kpkppkpk'];
export function smileRows(outfit: Outfit): string[] {
  if (isMini(outfit)) {
    const small = botRows(outfit);
    if (parts(outfit).base === 'code') small.splice(1, 3, '..kggggggk..', '.ckppppppkc.', '.ckkkppkkkc.');
    return small.map(miniSmile);
  }
  // メガネはかけたまま、レンズの中の目を細める
  const rows = botRows(outfit).map((r) => r.replace('ewweewwe', 'ekkeekke').replace('ewkeewke', 'ewweewwe').replace('pwwppwwp', SMILE_EYES[0]).replace('pwkppwkp', SMILE_EYES[1]));
  // サングラスはおでこに上げて、目を見せる
  const { base, crown } = parts(outfit);
  if (base === 'code') rows.splice(crown.length + 2, 3, HEAD_CODE[3], `ce${SMILE_EYES[0]}ec`, `ce${SMILE_EYES[1]}ec`);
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
