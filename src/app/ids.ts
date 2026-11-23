/** セッション ID から、画面の Claude（アバター）の ID を作る */
export const agentIdOf = (sessionId: string) => `claude:${sessionId}`;
