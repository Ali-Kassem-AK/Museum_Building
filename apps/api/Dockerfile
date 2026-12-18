FROM node:22-slim AS builder

WORKDIR /repo
RUN corepack enable

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages/shared ./packages/shared
COPY apps/api ./apps/api

RUN pnpm install --frozen-lockfile --filter @our-museum/api...
RUN pnpm --filter @our-museum/shared build && pnpm --filter @our-museum/api build

FROM node:22-slim AS runner

WORKDIR /repo
RUN corepack enable
ENV NODE_ENV=production
ENV PORT=7860

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY --from=builder /repo/packages/shared/dist ./packages/shared/dist
COPY apps/api/package.json ./apps/api/package.json
COPY --from=builder /repo/apps/api/dist ./apps/api/dist

RUN pnpm install --frozen-lockfile --prod --filter @our-museum/api...

EXPOSE 7860
CMD ["node", "apps/api/dist/index.js"]
