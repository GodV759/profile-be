# syntax=docker/dockerfile:1

# Node 24 LTS: Prisma 7 chưa hỗ trợ Node 26. Node 24 không còn corepack, nên cài pnpm bằng npm.
# ---- base: Node + pnpm ----
FROM node:24-slim AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    CI=true
RUN npm install -g pnpm@12.30.1 && npm cache clean --force
WORKDIR /app

# ---- deps: toàn bộ dependencies để build ----
FROM base AS deps
# pnpm-workspace.yaml chứa danh sách package được chạy script cài đặt (prisma).
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --store-dir /pnpm/store

# ---- build: sinh Prisma Client rồi biên dịch TypeScript ra dist/ ----
FROM deps AS build
COPY nest-cli.json tsconfig.json tsconfig.build.json prisma.config.ts ./
COPY prisma ./prisma
COPY src ./src
RUN pnpm build

# ---- prod-deps: chỉ dependencies cần lúc chạy (gồm prisma CLI cho migrate) ----
FROM base AS prod-deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod --store-dir /pnpm/store

# ---- runtime: image cuối, không có pnpm, compiler hay mã nguồn TS ----
FROM node:24-slim AS runtime
ENV NODE_ENV=production \
    PORT=4000
WORKDIR /app
COPY --chown=node:node package.json prisma.config.ts ./
COPY --chown=node:node prisma ./prisma
COPY --chown=node:node --from=prod-deps /app/node_modules ./node_modules
COPY --chown=node:node --from=build /app/dist ./dist
# Ảnh khi STORAGE_DRIVER=local (máy local, local-full). Gắn volume vào đây; production dùng R2.
RUN mkdir /app/storage && chown node:node /app/storage
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://localhost:'+(process.env.PORT||4000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
# Migration: docker compose run --rm migrate  (lệnh: node_modules/.bin/prisma migrate deploy)
CMD ["node", "dist/main.js"]
