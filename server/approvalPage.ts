import type { FlowRun } from '../src/domain/flow';
import type { Session } from '../src/domain/types';

const ENTITY: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ENTITY[c] ?? c);

const STATUS: Record<FlowRun['status'], string> = {
  waiting: '承認待ち',
  running: '実行中（終わったら Webhook か「完了にする」で次へ進みます）',
  succeeded: '完了しました',
  failed: '止まりました',
};

/**
 * スマホで開く承認ページ（同じ Wi-Fi の中だけ）。
 * プロンプトをコピーしてセッションを開き（スマホ / Mac）、そのセッションの中でスキルを実行してもらう。
 * 終わったらセッションが Webhook を叩くか、このページの「完了にする」で次の工程へ進む
 */
export function approvalPage(o: { run: FlowRun; session: Session | null; department: string; token: string }): string {
  const { run, session } = o;
  const open = run.status === 'waiting' || run.status === 'running';
  const base = `/api/flow/approve/${encodeURIComponent(o.token)}`;
  const url = session?.url ?? '';
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>承認：${esc(session?.title ?? 'Claude')}</title>
<style>
  :root{--bg:#161a33;--panel:#20254a;--panel2:#2c3262;--line:#3a4175;--ink:#eef0ff;--sub:#9aa3d0;--acc:#7c6cff}
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.6 -apple-system,"Hiragino Sans",sans-serif;padding:16px}
  main{max-width:560px;margin:0 auto;display:grid;gap:14px}
  h1{font-size:18px;margin:0}
  .sub{color:var(--sub);font-size:13px;margin:0}
  .state{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:8px 12px;font-size:13px}
  textarea{width:100%;min-height:160px;background:var(--panel2);color:var(--ink);border:1px solid var(--line);border-radius:10px;padding:10px;font:13px/1.5 ui-monospace,Menlo,monospace}
  .row{display:grid;gap:8px}
  button,a.btn{display:block;width:100%;text-align:center;border:0;border-radius:12px;padding:13px;font:inherit;font-weight:600;cursor:pointer;text-decoration:none}
  .primary{background:var(--acc);color:#fff}
  .plain{background:var(--panel2);color:var(--ink)}
  .danger{background:transparent;color:#ff9a8a;border:1px solid #6b3a3a}
  details{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:10px 12px}
  summary{cursor:pointer;font-weight:600}
  .msg{color:#8fe3b0;font-size:13px;min-height:1.2em;margin:0}
</style>
</head>
<body>
<main>
  <div>
    <h1>${esc(session?.title ?? 'Claude')} で /${esc(run.skill)}</h1>
    <p class="sub">${esc(o.department)}・${esc(run.outputDir ?? '')}</p>
  </div>
  <div class="state">状態：${esc(STATUS[run.status])}${run.error ? `<br>${esc(run.error)}` : ''}</div>
  ${
    open
      ? `<div class="row">
    <label class="sub" for="p">① このプロンプトをコピー</label>
    <textarea id="p" readonly>${esc(run.prompt ?? '')}</textarea>
    <button class="plain" id="copy" type="button">プロンプトをコピー</button>
  </div>
  <div class="row">
    <span class="sub">② セッションを開いて貼り付け、送信</span>
    ${url ? `<a class="btn primary" id="open" href="${esc(url)}" target="_blank" rel="noopener">スマホでセッションを開く</a>` : ''}
    <button class="plain" id="mac" type="button">Mac の Claude Desktop で開く</button>
  </div>
  <p class="msg" id="msg" role="status"></p>
  <details>
    <summary>③ 終わったら（Webhook が叩かれない場合）</summary>
    <form method="post" action="${base}/complete" class="row" style="margin-top:8px">
      <textarea name="result" placeholder="結果（次の工程に渡す内容）" style="min-height:100px"></textarea>
      <button class="primary" type="submit">完了にして次へ進む</button>
    </form>
  </details>
  <form method="post" action="${base}/cancel"><button class="danger" type="submit">取り消してフローを止める</button></form>`
      : `<p class="sub">この工程はもう終わっています。</p>`
  }
</main>
<script>
  const msg = (t) => { const m = document.getElementById('msg'); if (m) m.textContent = t; };
  const started = () => fetch('${base}/start', { method: 'POST' });
  // スマホから http（同じ Wi-Fi）で開くとクリップボードの機能が使えないことが多いので、選択してコピーを先に試す
  document.getElementById('copy')?.addEventListener('click', async () => {
    const p = document.getElementById('p');
    p.focus(); p.select(); p.setSelectionRange(0, p.value.length);
    let ok = false;
    try { ok = document.execCommand('copy'); } catch {}
    if (!ok && navigator.clipboard) {
      try {
        await Promise.race([navigator.clipboard.writeText(p.value), new Promise((_, reject) => setTimeout(reject, 1500))]);
        ok = true;
      } catch {}
    }
    msg(ok ? 'コピーしました' : 'コピーできませんでした。枠の中を長押しして選択し、コピーしてください');
  });
  document.getElementById('open')?.addEventListener('click', () => { started(); });
  document.getElementById('mac')?.addEventListener('click', async () => {
    const r = await fetch('${base}/open-mac', { method: 'POST' });
    msg(r.ok ? 'Mac で開きました。プロンプトを貼り付けて送信してください' : 'Mac で開けませんでした');
  });
</script>
</body>
</html>`;
}

/** 操作のあとに出す短いページ */
export function messagePage(title: string, body: string): string {
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{margin:0;background:#161a33;color:#eef0ff;font:15px/1.6 -apple-system,"Hiragino Sans",sans-serif;padding:24px}main{max-width:560px;margin:0 auto}</style></head>
<body><main><h1 style="font-size:18px">${esc(title)}</h1><p>${esc(body)}</p></main></body></html>`;
}
