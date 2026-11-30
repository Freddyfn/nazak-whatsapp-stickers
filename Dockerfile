FROM node:22-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src

RUN npm run build \
  && npm prune --omit=dev \
  && rm -rf node_modules/ffmpeg-static/ffmpeg node_modules/ffprobe-static/bin

FROM node:22-alpine

RUN apk add --no-cache ffmpeg fontconfig ttf-dejavu

WORKDIR /app

COPY --from=builder --chown=node:node /app/package.json ./package.json
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/dist ./dist

RUN mkdir -p /app/storage/auth_info /app/storage/data \
  && chown -R node:node /app/storage

USER node

ENV NODE_ENV=production
ENV FFMPEG_PATH=/usr/bin/ffmpeg
ENV FFPROBE_PATH=/usr/bin/ffprobe
ENV HEALTH_PORT=8080
ENV AUTH_DIR=/app/storage/auth_info
ENV DATA_DIR=/app/storage/data

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/health || exit 1

CMD ["node", "dist/index.js"]
