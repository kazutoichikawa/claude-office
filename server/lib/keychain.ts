import { spawn } from 'node:child_process';

/** Jira の API トークンの置き場所（macOS のログイン Keychain の1件）。テストでは CLAUDE_OFFICE_SECURITY で偽物に替える */
const SECURITY = process.env.CLAUDE_OFFICE_SECURITY ?? '/usr/bin/security';
const SERVICE = 'Claude Office';
const ACCOUNT = 'jira-api-token';
/** ロックを外す画面が出たときに、利用者が答えるのを待つ時間 */
const TIMEOUT_MS = 30_000;
/** security の終了コード：その項目が無い */
const NOT_FOUND = 44;

/** 画面にそのまま出せるエラー（errorHandler が status と message を返す）。トークンや security の出力は入れない */
export class KeychainError extends Error {
  readonly expose = true;
  readonly status = 500;
  constructor(what: string) {
    super(`Keychain ${what}。Mac の「キーチェーンアクセス」で、ログインのキーチェーンがロックされていないか確かめてください`);
  }
}

/** 終了コードと標準出力。起動できないか時間切れなら code は null */
function security(args: string[], input = ''): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve) => {
    const child = spawn(SECURITY, args, { stdio: ['pipe', 'pipe', 'ignore'], timeout: TIMEOUT_MS });
    let out = '';
    child.stdout.setEncoding('utf8').on('data', (s: string) => {
      out += s;
    });
    child.stdin.on('error', () => {}); // 読まずに終わったとき。結果は終了コードで見る
    child.on('error', () => resolve({ code: null, out: '' }));
    child.on('close', (code) => resolve({ code, out }));
    child.stdin.end(input);
  });
}

/** 登録していなければ null */
export async function readToken(): Promise<string | null> {
  const { code, out } = await security(['find-generic-password', '-s', SERVICE, '-a', ACCOUNT, '-w']);
  if (code === NOT_FOUND) return null;
  if (code !== 0) throw new KeychainError('からトークンを読めませんでした');
  return out.trim() || null;
}

/** 登録する。あれば置き換える。引数はプロセスの一覧に出るので、標準入力で渡す */
export async function saveToken(token: string): Promise<void> {
  await security(['-i'], `add-generic-password -U -s "${SERVICE}" -a ${ACCOUNT} -X ${Buffer.from(token).toString('hex')}\n`);
  // -i は、中のコマンドが失敗しても 0 で終わるので、読み直して確かめる
  if ((await readToken()) !== token) throw new KeychainError('にトークンを保存できませんでした');
}

/** 消す。もう無ければ何もしない */
export async function removeToken(): Promise<void> {
  const { code } = await security(['delete-generic-password', '-s', SERVICE, '-a', ACCOUNT]);
  if (code !== 0 && code !== NOT_FOUND) throw new KeychainError('からトークンを削除できませんでした');
}
