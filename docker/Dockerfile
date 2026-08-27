# syntax=docker/dockerfile:1

# ---------- 构建阶段 ----------
FROM node:24-alpine AS builder

RUN apk update && apk upgrade --no-cache

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

# ---------- 运行阶段 ----------
FROM node:24-alpine AS runner

RUN apk update && apk upgrade --no-cache

ENV TZ=Asia/Shanghai
RUN apk add --no-cache tzdata && cp /usr/share/zoneinfo/Asia/Shanghai /etc/localtime && echo "Asia/Shanghai" > /etc/timezone && rm -rf /var/cache/apk/*

ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0

WORKDIR /app

RUN npm install -g pm2 pm2-logrotate

RUN pm2 install pm2-logrotate \
  && pm2 set pm2-logrotate:rotateInterval "59 59 23 * * *" \
  && pm2 set pm2-logrotate:max_size 20M \
  && pm2 set pm2-logrotate:retain 30 \
  && pm2 set pm2-logrotate:compress true \
  && pm2 set pm2-logrotate:dateFormat YYYY-MM-DD_HH-mm-ss \
  && pm2 dump

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY server.js start.js stop.js ecosystem.config.js ./
COPY lib ./lib
COPY --from=builder /app/dist ./dist

VOLUME ["/app/data", "/app/logs"]

EXPOSE 3000

CMD ["pm2-runtime", "start", "ecosystem.config.js"]
