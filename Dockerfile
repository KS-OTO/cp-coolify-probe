#
# 业务后台生产镜像（issue #12 制品瘦身终案：三方评审统一方案）
#
# 镜像矩阵（build-on-alpine 全链路，Docker 工程师实证 exit 0）：
#   runtime（默认目标）  web —— standalone 产物 + 裁剪后 alpine 运行基底
#   worker / auth / billing-worker / data-plane —— JS 打包物 + 同一运行基底
#   migrate（--target）  drizzle-kit 最小依赖（两步构建第 ① 步：仅建镜像不改库）
#   data-plane（--target）数据面独立进程（约束⑦）—— 同一 OpenAPIHandler 组合，旁路端口 3001
#
# 两步构建纪律（R6 折中终案）：
#   ① docker build --target migrate -t cp-api:migrate-deving-<sha> .
#   ② migrate 镜像对目标库执行迁移（compose tools profile，flock 串行）
#   ③ docker build --target runtime/worker -t web-<env>-<sha7> / worker-... .
#      （预渲染时 schema 已就位；预渲染仍需活 DB = 已知限制）
#
# 构建期 build-args：DATABASE_URL（预渲染活 DB）+ BETTER_AUTH_SECRET/URL +
# NEXT_PUBLIC_*（构建期内联，按环境构建——晋升 = 同 sha 重建）；runtime 不携带
# 密钥 ARG。CI=true 兜底 drizzle strict 无 TTY 静默跳过。
#
# 基底策略（issue #12 剩余项）：
#   build-base   oven/bun alpine 全量工具链，仅构建阶段使用
#   runtime-base alpine + 仅拷贝 bun 二进制，运行镜像不含构建工具/包管理器
# 双变体裁剪：build-on-musl 根除 gnu/musl 错配；sharp 已按 images.unoptimized
# 关闭并从 standalone 裁剪，恢复 next/image 时需重新评估原生二进制门禁。

ARG BUN_VERSION=1.4.4

# ---------- build-base：构建期完整 Bun 工具链 ----------
FROM oven/bun:${BUN_VERSION}-alpine AS build-base
RUN sed -i "s/dl-cdn.alpinelinux.org/mirrors.aliyun.com/" /etc/apk/repositories \
  && apk add --no-cache tzdata
ENV TZ=Asia/Shanghai \
    BUN_INSTALL_CACHE_DIR=/tmp/bun-cache

# ---------- bun-bin：解析符号链接，产出可独立拷入运行基底的 bun ----------
FROM build-base AS bun-bin
RUN cp -L "$(command -v bun)" /bun && chmod 0755 /bun

# ---------- runtime-base：最小运行基底（无包管理器/构建工具） ----------
FROM alpine:3.22 AS runtime-base
RUN sed -i "s/dl-cdn.alpinelinux.org/mirrors.aliyun.com/" /etc/apk/repositories \
  && apk add --no-cache ca-certificates tzdata libstdc++ libgcc \
  && addgroup -g 1000 bun \
  && adduser -u 1000 -G bun -D -h /home/bun -s /sbin/nologin bun
COPY --from=bun-bin /bun /usr/local/bin/bun
# 构建期冒烟：确认最小根文件系统足以加载 bun（缺 musl 运行库会在此失败，
# 而不是等到容器启动才暴露）
RUN bun --version
ENV TZ=Asia/Shanghai

# ---------- deps：全量依赖（build 与 worker-bundle 共用；bunfig 铁律同批 COPY） ----------
FROM build-base AS deps
WORKDIR /app
COPY package.json bun.lock bunfig.toml ./
RUN --mount=type=cache,target=/tmp/bun-cache \
  bun install --frozen-lockfile

# ---------- build：应用构建（standalone 产出） ----------
FROM deps AS build
WORKDIR /app
COPY . .

ARG DATABASE_URL
ARG BETTER_AUTH_SECRET
ARG BETTER_AUTH_URL
ARG NEXT_PUBLIC_APP_URL
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_TENCENT_RUM_APP_ID
ARG NEXT_PUBLIC_TENCENT_RUM_REGION
ARG APP_BUILD_TIME
ARG APP_COMMIT_SHA
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    CI=true \
    DATABASE_URL=${DATABASE_URL} \
    BETTER_AUTH_SECRET=${BETTER_AUTH_SECRET} \
    BETTER_AUTH_URL=${BETTER_AUTH_URL} \
    NEXT_PUBLIC_APP_URL=${NEXT_PUBLIC_APP_URL} \
    NEXT_PUBLIC_SITE_URL=${NEXT_PUBLIC_SITE_URL} \
    NEXT_PUBLIC_TENCENT_RUM_APP_ID=${NEXT_PUBLIC_TENCENT_RUM_APP_ID} \
    NEXT_PUBLIC_TENCENT_RUM_REGION=${NEXT_PUBLIC_TENCENT_RUM_REGION} \
    APP_BUILD_TIME=${APP_BUILD_TIME} \
    APP_COMMIT_SHA=${APP_COMMIT_SHA}

# 顺序：版本一致性 → i18n 字典 → OpenAPI 文档 → 构建（standalone）→ 裁剪
# 注：drizzle 迁移已按两步构建外置（migrate target 先行对目标库执行），
#     此处不再隐式改库；预渲染仍需活 DB（已知限制，中期 dynamic/PPR 收敛）
# version:check（issue #45 US-4）必须在 openapi:generate 之前：校验对象是
# 仓库内已提交的 OpenAPI 生成物与新 SSoT 是否漂移，先重新生成会掩盖漂移。
# .next/cache 走 BuildKit cache mount，跨构建复用且不落镜像层。
RUN --mount=type=cache,target=/app/.next/cache \
  bun run version:check \
  && bun run intlayer:build \
  && bun run openapi:generate \
  && bun --bun next build \
  && find .next/standalone -mindepth 1 -maxdepth 1 \
       ! -name '.next' ! -name 'node_modules' \
       ! -name 'server.js' ! -name 'package.json' \
       -exec rm -rf {} + \
  && rm -rf .next/standalone/node_modules/sharp .next/standalone/node_modules/@img

# ---------- worker-bundle：email-worker JS 打包（无需 DB/密钥） ----------
FROM deps AS worker-bundle
# 打包入口解析 import 闭包：需要源码 + tsconfig 路径别名（node_modules 已在 deps）
COPY tsconfig.json ./
COPY scripts ./scripts
COPY src ./src
# react-server 条件用于把 server-only 解析为空模块；但同一条件会让
# react-dom/server 解析到 RSC 桩（@react-email/render 动态 import 后会抛
# "react-dom/server is not supported in React Server Components"）。
# worker 不是 RSC 环境：仅移除 react-dom/server 的 react-server 条件映射，
# 其余包（server-only）继续享受 react-server 空实现。
RUN bun -e 'const fs=require("node:fs");for(const name of ["react","react-dom"]){const p="node_modules/"+name+"/package.json";const j=JSON.parse(fs.readFileSync(p,"utf8"));const strip=(v)=>{if(!v||typeof v!=="object")return;delete v["react-server"];for(const x of Object.values(v))strip(x);};strip(j.exports);fs.writeFileSync(p,JSON.stringify(j));}'
RUN bun build --target=bun --conditions=react-server \
      scripts/run-email-worker.ts --outfile dist/email-worker.js

# ---------- data-plane-bundle：数据面 JS 打包（P3-05 约束⑦ 旁路部署） ----------
# 与 Next 侧共用同一 OpenAPIHandler 组合（`src/server/app-rest/handler.ts`）；
# react-server 条件仅用于把 `server-only` 解析为空模块（本进程非 RSC）
FROM deps AS data-plane-bundle
WORKDIR /app
COPY tsconfig.json ./
COPY src ./src
COPY version.json ./
RUN bun build --target=bun --conditions=react-server \
      src/server/data-plane/server.ts --outfile dist/data-plane.js

# ---------- auth-bundle：独立认证服务 JS 打包（ADR-0003 D2） ----------
FROM deps AS auth-bundle
WORKDIR /app
COPY tsconfig.json ./
COPY src ./src
COPY version.json ./
RUN bun build --target=bun --conditions=react-server \
      src/server/auth-standalone.ts --outfile dist/auth.js

# ---------- billing-worker-bundle：订阅取消 outbox worker ----------
FROM deps AS billing-worker-bundle
WORKDIR /app
COPY tsconfig.json ./
COPY scripts ./scripts
COPY src ./src
RUN bun build --target=bun --conditions=react-server \
      scripts/run-billing-worker.ts --outfile dist/billing-worker.js

# ---------- migrate-deps：迁移执行器最小依赖（不继承 deps 全量树） ----------
# 依赖清单与锁文件随代码提交（deploy/images/migrate/），`--frozen-lockfile` 构建
# 保证传递依赖可复现；升级 drizzle-kit/postgres 时在该目录 `bun install` 后提交 lock。
# `@better-auth/utils` 供槽位部署脚本复用本镜像生成 scrypt 管理员密码哈希
# （deploy-slot-remote.sh 第 5 步），缺失会让 seed admin 直接失败。
FROM build-base AS migrate-deps
WORKDIR /migrate
COPY deploy/images/migrate/package.json deploy/images/migrate/bun.lock ./
RUN --mount=type=cache,target=/tmp/bun-cache \
  bun install --frozen-lockfile

# ---------- migrate：一次性 DDL 容器（drizzle-kit 最小环境；不改库，仅提供执行） ----------
FROM runtime-base AS migrate
WORKDIR /app
COPY --from=migrate-deps /migrate/node_modules ./node_modules
COPY --from=migrate-deps /migrate/package.json ./package.json
# 专用配置只声明 out + dbCredentials，不 import src/db/schema，避免迁移容器
# 依赖整棵业务模块；schema 变更仍由开发机 db:generate 生成 SQL。
COPY deploy/images/migrate/drizzle.config.ts ./drizzle.config.ts
COPY drizzle ./drizzle
# migrate 阶段同样非 root（drizzle-kit 仅读迁移文件 + 连库执行 DDL）
USER bun
# 直接执行 bin.cjs：runtime-base 不携带 bunx
CMD ["bun", "./node_modules/drizzle-kit/bin.cjs", "migrate"]

# ---------- runtime：web（standalone + alpine） ----------
FROM runtime-base AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

ARG APP_BUILD_TIME
ENV APP_BUILD_TIME=${APP_BUILD_TIME}
# 构建提交短 SHA（可选：未注入时版本 API 的 commitSha 为 null；版本号本身随源码树，无需 build-arg）
ARG APP_COMMIT_SHA
ENV APP_COMMIT_SHA=${APP_COMMIT_SHA}

# standalone 自包含（server.js + 精简 node_modules + package.json）
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
COPY --from=build /app/.intlayer ./.intlayer
# R1 硬门槛：openapi 生成物显式携带（standalone trace 已排除 src/，
# 运行时仍按字符串路径读取 src/lib/openapi/generated/openapi.json）
COPY --from=build /app/src/lib/openapi/generated ./src/lib/openapi/generated
# R1 同款：外部文档域目录为运行时字符串路径读取（api-docs/sources/*.json），
# trace 已排除 api-docs/；缺失时文档站会自动降级为单文档 UI，不会报错
COPY --from=build /app/api-docs ./api-docs
# 数据面产物随镜像携带（约束⑦：同镜像第二 entrypoint —— `--entrypoint bun <img> data-plane.js`）
COPY --from=data-plane-bundle /app/dist/data-plane.js ./data-plane.js
# 本地存储兜底目录（未配置 STORAGE_LOCAL_ROOT 时使用 /app/data/uploads）
RUN mkdir -p /app/data/uploads && chown -R bun:bun /app/data

USER bun
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD bun -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# standalone server.js：bun 直跑（R3 风险项：SIGTERM/优雅退出行为已在验收清单）
CMD ["bun", "server.js"]

# ---------- worker：email-worker（alpine + 打包物） ----------
FROM runtime-base AS worker
WORKDIR /app
ENV NODE_ENV=production \
    TZ=Asia/Shanghai
# 打包时 --conditions=react-server 已内联解析 server-only，运行时无需条件
COPY --from=worker-bundle /app/dist/email-worker.js ./email-worker.js
USER bun
# 无 HEALTHCHECK（常驻轮询无 HTTP 端点；compose 侧 disable）
CMD ["bun", "email-worker.js"]

# ---------- data-plane：数据面独立进程（约束⑦ 旁路部署） ----------
FROM runtime-base AS data-plane
WORKDIR /app
ENV NODE_ENV=production \
    DATA_PLANE_PORT=3001 \
    TZ=Asia/Shanghai
COPY --from=data-plane-bundle /app/dist/data-plane.js ./data-plane.js
USER bun
EXPOSE 3001
# 探活走数据面自身 /healthz（不含 DB 探测：数据面只承载已迁出的少数路径）
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD bun -e "fetch('http://127.0.0.1:3001/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["bun", "data-plane.js"]

# ---------- api：业务 API 入口（与 web 同产物；禁止由本入口承载认证） ----------
FROM runtime AS api
ENV APP_SURFACE=api
# 同一 standalone 产物；入口网关只路由 /api/v1、/api/rpc、/openapi.json
CMD ["bun", "server.js"]

# ---------- auth：独立认证 Deployment（只服务 /api/auth/*） ----------
FROM runtime-base AS auth
WORKDIR /app
ENV NODE_ENV=production \
    AUTH_PORT=3100 \
    TZ=Asia/Shanghai
COPY --from=auth-bundle /app/dist/auth.js ./auth.js
USER bun
EXPOSE 3100
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD bun -e "fetch('http://127.0.0.1:3100/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["bun", "auth.js"]

# ---------- billing-worker：订阅取消 outbox 消费 ----------
FROM runtime-base AS billing-worker
WORKDIR /app
ENV NODE_ENV=production \
    TZ=Asia/Shanghai
COPY --from=billing-worker-bundle /app/dist/billing-worker.js ./billing-worker.js
USER bun
CMD ["bun", "billing-worker.js"]
