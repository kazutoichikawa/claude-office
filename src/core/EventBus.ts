type Handler<T> = (payload: T) => void;

/** Phaser 側と DOM UI 側をつなぐ型付きイベントバス */
export class EventBus<E extends object> {
  private handlers = new Map<keyof E, Set<Handler<never>>>();

  on<K extends keyof E>(type: K, h: Handler<E[K]>): () => void {
    let set = this.handlers.get(type);
    if (!set) this.handlers.set(type, (set = new Set()));
    set.add(h as Handler<never>);
    return () => set.delete(h as Handler<never>);
  }

  emit<K extends keyof E>(type: K, payload: E[K]): void {
    this.handlers.get(type)?.forEach((h) => (h as Handler<E[K]>)(payload));
  }
}

export interface AppEvents {
  /** キャンバス上のアバターがクリックされた */
  'agent:click': { agentId: string; sessionId?: string };
  /** Claude が席に着いた / 退席した（セッション作成・終了の反映用） */
  'agent:added': { agentId: string; zoneId: string };
  'agent:removed': { agentId: string; zoneId: string };
}

export const bus = new EventBus<AppEvents>();
