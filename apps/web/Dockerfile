FROM node:22-slim AS builder

WORKDIR /repo
RUN corepack enable

ARG VITE_REALTIME_URL=wss://aliiis-museum-realtime.hf.space
ARG VITE_API_URL=https://aliiis-museum-api.hf.space
ENV VITE_REALTIME_URL=$VITE_REALTIME_URL
ENV VITE_API_URL=$VITE_API_URL

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages/shared ./packages/shared
COPY packages/ui ./packages/ui
COPY apps/web ./apps/web

RUN pnpm install --frozen-lockfile --filter @our-museum/web...
RUN pnpm --filter @our-museum/shared build && pnpm --filter @our-museum/ui build && pnpm --filter @our-museum/web build

FROM nginx:1.27-alpine AS runner

COPY apps/web/nginx.conf /etc/nginx/nginx.conf
COPY --from=builder /repo/apps/web/dist /usr/share/nginx/html

EXPOSE 7860
CMD ["nginx", "-g", "daemon off;"]
