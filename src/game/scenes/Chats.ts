import type { Agent } from '@/game/objects/Agent';
import { LOBBY_ID, roomWalk, type Box, type WorldLayout } from '@/game/world/officeLayout';

/** 向かい合って立つ間隔（ドット）。会話中の短い名札（style.css の .chat）が重ならない広さ */
const APART = 34;
/** これより離れている相手には話しかけない */
const NEAR = 110;
/** 次に話し始めるまで（ミリ秒） */
const WAIT_MIN = 3_000;
const WAIT_MAX = 12_000;
/** 会えないまま、これだけ経ったらやめる */
const GIVE_UP = 15_000;

interface Chat {
  pair: [Agent, Agent];
  startedAt: number;
  /** 2人がそろった時刻と、話す長さ（ミリ秒） */
  metAt: number | null;
  length: number;
}

const between = (min: number, max: number) => min + Math.random() * (max - min);
const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);

/**
 * 手の空いている Claude 2人が、ときどき近寄って話す（部屋ごとと、通路で1組まで）。
 * 吹き出しは利用者の対応が要るときだけのものなので使わず、口元の点と、うなずく動きで表す。
 */
export class Chats {
  private chats = new Map<string, Chat>();
  private nextAt = new Map<string, number>();

  update(now: number, agents: ReadonlyMap<string, Agent>, world: WorldLayout): void {
    for (const [zoneId, chat] of this.chats) if (!this.advance(chat, now, agents)) this.end(zoneId, now);

    const free = new Map<string, Agent[]>();
    for (const a of agents.values()) {
      if (!this.nextAt.has(a.zoneId)) this.nextAt.set(a.zoneId, now + between(WAIT_MIN, WAIT_MAX));
      if (a.canChat && !this.chats.has(a.zoneId) && now >= (this.nextAt.get(a.zoneId) ?? 0)) free.set(a.zoneId, [...(free.get(a.zoneId) ?? []), a]);
    }
    for (const [zoneId, list] of free) this.start(zoneId, list, now, world);
  }

  private start(zoneId: string, list: Agent[], now: number, world: WorldLayout): void {
    this.nextAt.set(zoneId, now + between(WAIT_MIN, WAIT_MAX)); // 相手がいなければ、また少しあとで
    const zone = world.zones.find((z) => z.dept.id === zoneId);
    const a = list[Math.floor(Math.random() * list.length)];
    // 通路では、同じ段の通路にいる相手とだけ話す（部屋を横切らない。すきまにいる人は除く）
    const inside = (p: Agent, h: Box) => p.y >= h.y && p.y <= h.y + h.height;
    const area: Box | undefined = zoneId === LOBBY_ID ? world.halls.find((h) => inside(a, h)) : zone && roomWalk(zone);
    const near = list.filter((b) => b !== a && (zoneId !== LOBBY_ID || (area && inside(b, area))) && Math.hypot(b.x - a.x, b.y - a.y) < NEAR);
    const b = near[Math.floor(Math.random() * near.length)];
    if (!area || !b) return;
    const [left, right] = a.x <= b.x ? [a, b] : [b, a];
    const x = clamp((a.x + b.x) / 2, area.x + APART / 2, area.x + area.width - APART / 2);
    const y = clamp((a.y + b.y) / 2, area.y, area.y + area.height);
    left.meetAt(x - APART / 2, y, false);
    right.meetAt(x + APART / 2, y, true);
    this.chats.set(zoneId, { pair: [left, right], startedAt: now, metAt: null, length: between(5_000, 10_000) });
  }

  /** 会話を進める。終わった・続けられなくなったら false */
  private advance(chat: Chat, now: number, agents: ReadonlyMap<string, Agent>): boolean {
    const { pair } = chat;
    // 仕事や承認待ちが入った・つままれた・いなくなった
    if (pair.some((a) => agents.get(a.id) !== a || !a.meeting)) return false;
    if (chat.metAt === null) {
      if (!pair.every((a) => a.met)) return now - chat.startedAt < GIVE_UP;
      chat.metAt = now;
    }
    const t = now - chat.metAt;
    if (t > chat.length) return false;
    // 交互に話し、最後は2人で笑う
    const laugh = t > chat.length - 1_200;
    const turn = Math.floor(t / 1_400) % 2;
    for (const [i, a] of pair.entries()) a.say(laugh ? 'laugh' : i === turn ? 'talk' : 'listen');
    return true;
  }

  private end(zoneId: string, now: number): void {
    for (const a of this.chats.get(zoneId)?.pair ?? []) a.endMeeting();
    this.chats.delete(zoneId);
    this.nextAt.set(zoneId, now + between(WAIT_MIN, WAIT_MAX));
  }
}
