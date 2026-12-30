type Handler<T> = (payload: T) => void;

/** Phaser 側と DOM UI 側をつなぐ型付きイベントバス */
export class EventBus<E extends object> {
  private handlers = new Map<keyof E, Set<Handler<never>>>();

  on<K extends keyof E>(type: K, h: Handler<E[K]>): () => void {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    set.add(h as Handler<never>);
    return () => set.delete(h as Handler<never>);
  }

  emit<K extends keyof E>(type: K, payload: E[K]): void {
    for (const h of this.handlers.get(type) ?? []) (h as Handler<E[K]>)(payload);
  }
}

export interface AppEvents {
  /** キャンバス上のアバターが押された（クリックかドラッグかは agentDrag が決める） */
  'agent:press': { agentId: string; sessionId?: string; clientX: number; clientY: number };
  /** キャンバス上のアバターがクリックされた */
  'agent:click': { agentId: string; sessionId?: string };
  /** Claude が席に着いた / 退席した（セッション作成・終了の反映用） */
  'agent:added': { agentId: string; zoneId: string };
  'agent:removed': { agentId: string; zoneId: string };
}

export const bus = new EventBus<AppEvents>();
