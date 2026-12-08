# ============================================================
# 班级学生信息管理系统 — Docker 镜像（跨浏览器持久化版）
# 多阶段构建：node 构建静态资源 → node 运行（静态伺服 + /api 数据同步）
#
# 数据持久化：挂载卷 /data（state.json 业务数据 + photos.json 社保卡照片）
# 任意浏览器访问同一地址，数据自动同步到服务器，跨设备/浏览器共享同一份数据。
#
# 构建镜像：
#   docker build -t class-student-system:latest .
# 运行（挂载持久卷，宿主 8080 → 容器 80）：
#   docker run -d -p 8080:80 -v csms-data:/data --name csms class-student-system:latest
#   （Windows 也可用绝对路径卷：-v D:\csms-data:/data）
# 访问：http://<NAS地址>:8080
# ============================================================

# ---------- 构建阶段 ----------
FROM node:20-alpine AS build
WORKDIR /app
# 使用国内镜像源，避免容器内从 registry.npmjs.org 拉包超时（npm ci 优先读
# package-lock.json 的 resolved 域名，lock 已统一为 npmmirror；此处再兜底一层）
RUN npm config set registry https://registry.npmmirror.com
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

# ---------- 运行阶段（node 伺服静态 + /api 数据同步，单容器） ----------
FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production \
    DATA_DIR=/data \
    PORT=80
COPY server.mjs ./
COPY --from=build /app/dist ./dist
VOLUME /data
EXPOSE 80
CMD ["node", "server.mjs"]
