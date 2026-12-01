ARG NODE_IMAGE=node:22-bookworm-slim
# 本番用イメージ：API（Koa）とビルドした画面（dist/）を1つのコンテナで出す（Cloud Run 向け）

# ---- ビルド（型チェック込み）----
FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

# ---- 実行 ----
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    PORT=8080 \
    STATIC_DIR=/app/dist
WORKDIR /app
COPY package.json package-lock.json ./
# 実行に要るものだけ（サーバーは tsx で TypeScript のまま動かす）
RUN npm ci --omit=dev && npm cache clean --force
COPY server ./server
COPY src/domain ./src/domain
COPY drizzle ./drizzle
COPY --from=build /app/dist ./dist
USER node
EXPOSE 8080
# 既定は API サーバー。マイグレーションは同じイメージで `node --import tsx server/migrate.ts`（Cloud Run ジョブ）
CMD ["node", "--import", "tsx", "server/index.ts"]
