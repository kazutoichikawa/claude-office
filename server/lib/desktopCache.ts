import { readdir, readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import v8 from 'node:v8';

/**
 * Claude Desktop の画面（claude.ai）が IndexedDB に残しているキャッシュを読む。チャットや Cowork の一覧が入っている。
 * 公開された仕様ではないので、読めなければ null を返す。Cookie などのログイン情報は読まない。書き込みもしない。
 *
 * ファイルの中身：Blink の包み（ff <版> 02 ＋ Snappy 圧縮）→ Blink の頭 → V8 の構造化複製データ
 */
const ROOT =
  process.env.CLAUDE_DESKTOP_CACHE_DIR ??
  path.join(homedir(), 'Library/Application Support/Claude/IndexedDB/https_claude.ai_0.indexeddb.blob');

export interface CachedQuery {
  queryKey?: unknown;
  state?: { data?: unknown };
}

function unsnappy(b: Buffer): Buffer {
  let p = 0;
  let size = 0;
  for (let shift = 0; ; shift += 7) {
    const c = b[p++];
    size |= (c & 127) << shift;
    if (c < 128) break;
  }
  if (size <= 0 || size > 100_000_000) throw new Error('大きさが正しくありません');
  const out = Buffer.alloc(size);
  let q = 0;
  while (p < b.length) {
    const tag = b[p++];
    let len: number;
    let off: number;
    switch (tag & 3) {
      case 0: {
        len = tag >> 2;
        if (len >= 60) {
          const n = len - 59;
          len = b.readUIntLE(p, n);
          p += n;
        }
        len++;
        b.copy(out, q, p, p + len);
        p += len;
        q += len;
        continue;
      }
      case 1:
        len = ((tag >> 2) & 7) + 4;
        off = ((tag >> 5) << 8) | b[p++];
        break;
      case 2:
        len = (tag >> 2) + 1;
        off = b.readUInt16LE(p);
        p += 2;
        break;
      default:
        len = (tag >> 2) + 1;
        off = b.readUInt32LE(p);
        p += 4;
    }
    if (off === 0 || off > q) throw new Error('壊れたデータです');
    for (let i = 0; i < len; i++, q++) out[q] = out[q - off];
  }
  return out;
}

/** この Node が読める V8 のデータの版 */
const V8_VERSION = v8.serialize(null)[1];

function decode(raw: Buffer): unknown {
  const b = raw[0] === 0xff && raw[2] === 2 ? unsnappy(raw.subarray(3)) : Buffer.from(raw);
  // Blink の頭（長さは版で変わる）のあとの、V8 のデータの始まり（ff <版>）を探す
  for (let i = 2; i < 40; i++) {
    if (b[i] !== 0xff || b[i + 1] < 13 || b[i + 1] > 20) continue;
    // Desktop のほうが新しい版でも、中身の作りはほぼ同じなので、読める版として読む
    b[i + 1] = Math.min(b[i + 1], V8_VERSION);
    return v8.deserialize(b.subarray(i));
  }
  return null;
}

let last: { key: string; queries: CachedQuery[] } | null = null;

export async function readDesktopQueries(): Promise<CachedQuery[] | null> {
  try {
    const names = await readdir(ROOT, { recursive: true, withFileTypes: true });
    const files = await Promise.all(
      names
        .filter((e) => e.isFile())
        .map(async (e) => {
          const file = path.join(e.parentPath, e.name);
          const s = await stat(file).catch(() => null);
          return s ? { file, at: s.mtimeMs, size: s.size } : null;
        }),
    );
    // 新しいものから、一覧の入ったキャッシュを探す
    for (const f of files.filter((x) => x !== null).sort((a, b) => b.at - a.at)) {
      const key = `${f.file}|${f.at}|${f.size}`;
      if (last?.key === key) return last.queries;
      try {
        const v = decode(await readFile(f.file)) as { clientState?: { queries?: unknown } } | null;
        const queries = v?.clientState?.queries;
        if (!Array.isArray(queries)) continue;
        last = { key, queries: queries as CachedQuery[] };
        return last.queries;
      } catch {
        // 別の用途のデータか、書き換え中。次を見る
      }
    }
  } catch {
    // Claude Desktop が無い・場所が変わった
  }
  return null;
}
