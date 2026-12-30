import { readdir, readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import v8 from 'node:v8';
import type { CachedQuery } from '@/domain/desktopSync';

/**
 * Claude Desktop の画面（claude.ai）が IndexedDB に残しているキャッシュを読む。チャットや Cowork の一覧が入っている。
 * 公開された仕様ではないので、読めなければ null を返す。Cookie などのログイン情報は読まない。書き込みもしない。
 *
 * 置き場所は大きさで変わる：大きければ blob フォルダのファイル、小さければ（64KB くらいまで）LevelDB の記録（*.log）の中。
 * 中身：Blink の包み（ff <版> 02 ＋ Snappy 圧縮）→ Blink の頭 → V8 の構造化複製データ
 */
const ROOT =
  process.env.CLAUDE_DESKTOP_CACHE_DIR ??
  path.join(homedir(), 'Library/Application Support/Claude/IndexedDB/https_claude.ai_0.indexeddb.blob');
const LOGS = ROOT.replace(/\.blob$/, '.leveldb');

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
  while (q < size) {
    if (p >= b.length) throw new Error('途中で切れています');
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

interface Cache {
  /** 保存した時刻 */
  at: number;
  queries: CachedQuery[];
}

function cacheOf(raw: Buffer): Cache | null {
  try {
    const v = decode(raw) as { timestamp?: unknown; clientState?: { queries?: unknown } } | null;
    const queries = v?.clientState?.queries;
    return Array.isArray(queries) ? { at: Number(v?.timestamp) || 0, queries: queries as CachedQuery[] } : null;
  } catch {
    // 別の用途のデータか、書き換え中
    return null;
  }
}

/** LevelDB の記録（32KB の区切りごとに分かれている）をつなぎ直して、新しいものから返す */
function logRecords(b: Buffer): Buffer[] {
  const out: Buffer[] = [];
  let parts: Buffer[] = [];
  for (let p = 0; p + 7 <= b.length; ) {
    const left = 32_768 - (p % 32_768);
    if (left < 7) {
      p += left;
      continue;
    }
    const len = b.readUInt16LE(p + 4);
    const type = b[p + 6]; // 1=全部 2=はじめ 3=途中 4=おわり
    if (type < 1 || type > 4 || len > left - 7) {
      p += left; // 書きかけ
      parts = [];
      continue;
    }
    if (type <= 2) parts = [];
    parts.push(b.subarray(p + 7, p + 7 + len));
    if (type === 1 || type === 4) out.push(Buffer.concat(parts));
    p += 7 + len;
  }
  return out.reverse();
}

/** 記録の中の、いちばん新しいキャッシュ */
function cacheInLog(b: Buffer): Cache | null {
  for (const rec of logRecords(b)) {
    if (!rec.includes('clientState')) continue;
    for (let i = rec.indexOf(0xff); i >= 0; i = rec.indexOf(0xff, i + 1)) {
      const found = rec[i + 2] === 2 ? cacheOf(rec.subarray(i)) : null;
      if (found) return found;
    }
  }
  return null;
}

/** 変わっていないファイルは読み直さない */
const seen = new Map<string, { key: string; cache: Cache | null }>();

async function readCaches(dir: string, wanted: (name: string) => boolean, read: (b: Buffer) => Cache | null): Promise<Cache[]> {
  const names = await readdir(dir, { recursive: true, withFileTypes: true }).catch(() => []);
  const caches = await Promise.all(
    names
      .filter((e) => e.isFile() && wanted(e.name))
      .map(async (e) => {
        const file = path.join(e.parentPath, e.name);
        try {
          const s = await stat(file);
          const key = `${s.mtimeMs}|${s.size}`;
          const old = seen.get(file);
          if (old?.key === key) return old.cache;
          const cache = read(await readFile(file));
          seen.set(file, { key, cache });
          return cache;
        } catch {
          seen.delete(file); // 読む前に消えた
          return null;
        }
      }),
  );
  return caches.filter((c) => c !== null);
}

export async function readDesktopQueries(): Promise<CachedQuery[] | null> {
  const found = [
    ...(await readCaches(ROOT, () => true, cacheOf)),
    ...(await readCaches(LOGS, (name) => name.endsWith('.log'), cacheInLog)),
  ];
  return found.sort((a, b) => b.at - a.at)[0]?.queries ?? null;
}
