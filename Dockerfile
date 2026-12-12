# syntax=docker/dockerfile:1

FROM docker.io/oven/bun:1.4.3 AS bun

FROM docker.io/library/node:22-bookworm-slim AS builder
WORKDIR /app
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY . .
ENV DOCKER_BUILD=1 \
    NEXT_TELEMETRY_DISABLED=1
RUN bun run build

FROM docker.io/library/node:22-bookworm-slim AS runner
WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    TZ=Asia/Bangkok \
    HOSTNAME=0.0.0.0 \
    PORT=3000

RUN groupadd --system --gid 1001 nodejs \
    && useradd --system --uid 1001 --gid nodejs nextjs

COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public
RUN install -d -o nextjs -g nodejs .next/cache

USER nextjs
EXPOSE 3000

CMD ["node", "server.js"]
