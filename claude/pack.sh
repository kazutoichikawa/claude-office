#!/bin/bash
# Claude Desktop に入れる拡張機能（.mcpb）を claude/dist に作る
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p dist
rm -f dist/claude-office.mcpb
(cd connector && zip -qX ../dist/claude-office.mcpb manifest.json run.sh sandbox.sb index.mjs)
echo "$PWD/dist/claude-office.mcpb  … ダブルクリックして Claude Desktop に入れる"
