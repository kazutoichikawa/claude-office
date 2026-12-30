#!/bin/bash
# MCP サーバーを、macOS のサンドボックス（sandbox.sb）の中で起動する。環境変数も引き継がない
set -euo pipefail
dir="$(cd "$(dirname "$0")" && pwd -P)"
port="${CLAUDE_COMPANY_PORT:-8787}"
[[ "$port" =~ ^[0-9]+$ ]] || { echo "CLAUDE_COMPANY_PORT はポート番号にしてください" >&2; exit 1; }
# Claude Desktop から起動すると PATH に無いことがある
node="$(PATH="$PATH:/opt/homebrew/bin:/usr/local/bin" command -v node)" || { echo "Node.js が見つかりません" >&2; exit 1; }
node="$(realpath "$node")"
cd /
# 標準エラーは cat を通す。ログのファイルに直接つながっていると、サンドボックスの中の Node.js がそれを調べられずに落ちる
exec /usr/bin/env -i OPENSSL_CONF=/dev/null CLAUDE_COMPANY_PORT="$port" ${CLAUDE_COMPANY_TIMEOUT_MS:+CLAUDE_COMPANY_TIMEOUT_MS="$CLAUDE_COMPANY_TIMEOUT_MS"} \
  /usr/bin/sandbox-exec -D NODE="$node" -D NODE_HOME="$(dirname "$(dirname "$node")")" -D ENTRY="$dir/index.mjs" -D PORT="$port" \
  -f "$dir/sandbox.sb" "$node" "$dir/index.mjs" 2> >(exec cat >&2)
