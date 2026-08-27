# syntax=docker/dockerfile:1
# 构建命令（在仓库根目录执行）：
#   docker build -t 1panel-manager -f docker/Dockerfile .
# .dockerignore 需放在仓库根目录（Docker 只读取构建上下文根目录的 .dockerignore）

# ---------- 构建阶段 ----------
FROM node:24-alpine AS builder

WORKDIR /app

# 优先拷贝依赖清单，利用层缓存
COPY package.json package-lock.json ./
RUN npm ci

# 拷贝源码并构建前端（生成 dist/）
COPY . .
RUN npm run build

# ---------- 运行阶段 ----------
FROM node:24-alpine AS runner

# 设置时区为东八区（Asia/Shanghai），确保日志轮转按北京时间 23:59:59 执行
ENV TZ=Asia/Shanghai
RUN apk add --no-cache tzdata && cp /usr/share/zoneinfo/Asia/Shanghai /etc/localtime && echo "Asia/Shanghai" > /etc/timezone

ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0
# 可在运行时通过 -e DEFAULT_PASSWORD=xxx 覆盖默认后台密码（默认 admin123）

WORKDIR /app

# 安装 PM2（全局，用于容器内进程管理）及日志轮转模块
RUN npm install -g pm2 pm2-logrotate

# 配置 pm2-logrotate：每天 23:59:59 轮转、单文件 20M 也轮转、保留 30 份
RUN pm2 install pm2-logrotate \
  && pm2 set pm2-logrotate:rotateInterval "59 59 23 * * *" \
  && pm2 set pm2-logrotate:max_size 20M \
  && pm2 set pm2-logrotate:retain 30 \
  && pm2 set pm2-logrotate:compress true \
  && pm2 set pm2-logrotate:dateFormat YYYY-MM-DD_HH-mm-ss \
  && pm2 dump

# 仅拷贝运行所需文件
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY server.js start.js stop.js ecosystem.config.js ./
COPY lib ./lib
# dist 由 builder 阶段构建产生，需从 builder 阶段拷贝（不要从构建上下文 COPY，否则会被 .dockerignore 排除）
COPY --from=builder /app/dist ./dist

# sqlite 数据库目录与日志目录，分别挂载独立卷持久化
VOLUME ["/app/data", "/app/logs"]

# 应用监听端口
EXPOSE 3000

# 用 pm2-runtime 托管进程（fork 模式，由 ecosystem.config.js 定义）
CMD ["pm2-runtime", "start", "ecosystem.config.js"]
