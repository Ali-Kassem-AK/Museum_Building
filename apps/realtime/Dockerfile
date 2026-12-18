FROM node:22-slim AS builder

WORKDIR /repo
RUN corepack enable

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages/shared ./packages/shared
COPY apps/realtime ./apps/realtime

RUN pnpm install --frozen-lockfile --filter @our-museum/realtime...
RUN pnpm --filter @our-museum/shared build && pnpm --filter @our-museum/realtime build

FROM node:22-slim AS runner

WORKDIR /repo
RUN corepack enable
ENV NODE_ENV=production
ENV PORT=7860

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY --from=builder /repo/packages/shared/dist ./packages/shared/dist
COPY apps/realtime/package.json ./apps/realtime/package.json
COPY --from=builder /repo/apps/realtime/dist ./apps/realtime/dist

RUN pnpm install --frozen-lockfile --prod --filter @our-museum/realtime...

EXPOSE 7860
CMD ["node", "apps/realtime/dist/index.js"]
