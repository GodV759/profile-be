# syntax=docker/dockerfile:1

# ---- base: Node + pnpm (Node 26 không còn corepack, nên cài pnpm bằng npm) ----
FROM node:26-slim AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    CI=true
RUN npm install -g pnpm@12.30.1 && npm cache clean --force
WORKDIR /app

# ---- deps: toàn bộ dependencies để build ----
FROM base AS deps
COPY package.json pnpm-lock.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --store-dir /pnpm/store

# ---- build: biên dịch TypeScript ra dist/ ----
FROM deps AS build
COPY nest-cli.json tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN pnpm build

# ---- prod-deps: chỉ dependencies cần lúc chạy ----
FROM base AS prod-deps
COPY package.json pnpm-lock.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod --store-dir /pnpm/store

# ---- runtime: image cuối, không có pnpm, compiler hay mã nguồn TS ----
FROM node:26-slim AS runtime
ENV NODE_ENV=production \
    PORT=4000
WORKDIR /app
COPY --chown=node:node package.json ./
COPY --chown=node:node --from=prod-deps /app/node_modules ./node_modules
COPY --chown=node:node --from=build /app/dist ./dist
USER node
EXPOSE 4000
CMD ["node", "dist/main.js"]
