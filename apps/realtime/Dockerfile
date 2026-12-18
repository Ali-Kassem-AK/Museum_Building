FROM node:22-slim AS builder

WORKDIR /repo
RUN npm install -g pnpm@12.30.1

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages/shared ./packages/shared
COPY apps/realtime ./apps/realtime

RUN pnpm install --frozen-lockfile --filter @our-museum/realtime...
RUN pnpm --filter @our-museum/shared build && pnpm --filter @our-museum/realtime build
RUN pnpm --filter @our-museum/realtime --prod deploy --legacy /prod/realtime

FROM node:22-slim AS runner

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=7860

COPY --from=builder /prod/realtime ./

EXPOSE 7860
CMD ["node", "dist/index.js"]
