#!/bin/bash
# Claude Desktop に入れる2つ（スキルの zip と、拡張機能の .mcpb）を claude/dist に作る
set -euo pipefail
cd "$(dirname "$0")"
rm -rf dist && mkdir dist
(cd skill && zip -qrX ../dist/company-link.zip company-link -x '*.DS_Store')
(cd connector && zip -qrX ../dist/claude-company.mcpb . -x '*.DS_Store')
echo "$PWD/dist/company-link.zip  … Claude Desktop の設定のスキルでアップロード"
echo "$PWD/dist/claude-company.mcpb      … ダブルクリックして Claude Desktop に入れる"
