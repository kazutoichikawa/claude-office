import { FlowRunner } from '@server/flow';
import { notifyNtfy, publicBaseUrl } from '@server/notify';
import { publish } from '@server/lib/liveEvents';

/** フローの工程を動かす（Code の裏実行・承認待ちの通知・Webhook・手で使い終えたときの検知）。サーバーで1つだけ */
export const flows = new FlowRunner({
  publish: (run) => publish({ type: 'flow-run', run }),
  baseUrl: () => publicBaseUrl(Number(process.env.API_PORT ?? 8787)),
  notify: (n) => notifyNtfy(n),
});

/** フックで使われたのを見たスキル（フロー編集の候補に出す） */
export const seenSkills = new Set<string>();
