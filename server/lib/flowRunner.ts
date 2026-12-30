import { FlowRunner } from '@server/flow';
import { publish } from '@server/lib/liveEvents';

/** フローの工程を動かす（裏実行・Webhook・手で使い終えたときの検知）。サーバーで1つだけ */
export const flows = new FlowRunner({
  publish: (run) => publish({ type: 'flow-run', run }),
  baseUrl: `http://localhost:${process.env.API_PORT ?? 8787}`,
});

/** フックで使われたのを見たスキル（フロー編集の候補に出す） */
export const seenSkills = new Set<string>();
