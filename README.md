> **2026-11-30 全局变更**：Casdoor 已废止；APP 认证统一由 CP better-auth 承担（access 60 分钟，`get-session` 的 `set-auth-jwt` 滑动重签）；论坛/社区/Discourse 在国际版与国内版均不提供；设备记录型号/类型；DNS 上游由 rules-follow 按地域提供。
>
> 决策点（[cp#181 comment 7214648303](https://github.com/moatbit/cp/issues/181#issuecomment-7214648303)）：Flutter Auth SDK 已弃用（APP 直连认证）；团队放弃论坛产品（两版都不提供）；Casdoor 从未上线，不存在用户迁移。

<div align="center">

# CP · 业务管理后台

### 面向多端客户端（macOS / Windows / Android / Android TV / iOS / 鸿蒙）的业务中台

**Bun + Next.js 16 + TypeScript 7 · oRPC contract-first · better-auth(唯一身份源)**

[![Status](https://img.shields.io/badge/status-v2.0%20%E5%B7%B2%E4%BA%A4%E4%BB%98-brightgreen.svg)](./docs/requirements/app-v2-api-integration-plan.md)
[![CI](https://github.com/moatbit/cp/actions/workflows/ci.yml/badge.svg)](https://github.com/moatbit/cp/actions/workflows/ci.yml)
[![Bun ≥ 1.4.4](https://img.shields.io/badge/bun-%E2%89%A51.4.4-f9f1e1.svg?logo=bun)](https://bun.sh)
[![Next.js 16.4.6](https://img.shields.io/badge/Next.js-16.4.6-black.svg?logo=next.js)](https://nextjs.org)
[![TypeScript 7.0.2](https://img.shields.io/badge/TypeScript-7.0.2-3178C6.svg?logo=typescript)](https://www.typescriptlang.org)
<!-- 私有仓徽章必须带 token：Codecov UI → 该仓库 Settings → Badges & Graphs，复制含 token 的链接替换 CODECOV_BADGE_TOKEN -->

[![Codecov Coverage](https://codecov.io/github/moatbit/cp/branch/main/graph/badge.svg?token=CODECOV_BADGE_TOKEN)](https://app.codecov.io/github/moatbit/cp)

[APP v2.0 对接方案](./docs/requirements/app-v2-api-integration-plan.md) · [项目规则](./.trae/rules/项目规则.md)

</div>

---

## 📖 这是什么

CP（Control Panel）是 moatbit 的**业务管理后台**，同时是**APP 业务接口的唯一提供方**：

- **后台面**：管理人员/运营人员使用的 Web 界面——用户、规则集、Banner/公告、推送、日志、审计、设备台账。
- **接口面**：APP 调用的业务 API——设备注册与设备标识、规则集与规则包分发、统计上报、邀请与子设备、通知、诊断包、更新检查。
- **明确不是**：不是全平台 BFF，也不是 Casdoor 的会话代理。用户注册、登录、会话由 CP 内 better-auth 承担；Casdoor 已废止，不再作为 APP 入口或可选上游。

### 开源说明

本仓库是**业务系统**，不是通用脚手架。**非业务类的通用能力/模块会周期性对外开源**（如质量门禁、oRPC 契约骨架、i18n 层、AI 协作基础设施、横切中间件）；业务规则实现、设备台账、计费与运营数据**不开源**。两者共仓但边界清晰：通用能力放 `src/lib`、`src/components`、`.github`，业务放 `src/actions`、`src/server`、`src/extensions`。

---

## 🧭 系统边界（先读这段再写任何鉴权代码）

> 完整版见 [系统边界与认证纲领 v2.7](./docs/系统边界与认证纲领.md)。

```mermaid
graph TB
  App["APP（多端 Flutter）"] -->|"① 注册/登录/刷新（HTTP/JSON）"| Auth["CP Auth<br/>better-auth"]
  App -->|"② Bearer JWT（目标 access 60m）"| CP["CP 业务 API"]
  App -->|"③ 设备令牌（设备身份，CP 自签）"| CP
  Admin["管理员（admin）"] -->|"better-auth 会话 Cookie"| CP
  CP -->|"JWKS 本地验签"| Auth
  Auth -.->|"通用 OIDC（可选）"| IdP["企业 OIDC 提供方"]
```

| 主体               | 凭证                                          | 签发方         | CP 校验方式                                      |
| ------------------ | --------------------------------------------- | -------------- | ------------------------------------------------ |
| APP 用户（登录态） | better-auth JWT（目标 access 60m + 滑动重签） | CP better-auth | 本地 JWKS（EdDSA/ES256）+ `users.id`；撤销短名单 |
| 设备               | 设备令牌（EdDSA，绑定 `deviceId`，90 天滑动） | CP             | 本地公钥 + `jti` 黑名单                          |
| 管理员             | better-auth Session Cookie                    | CP             | 仅 `admin` 角色，fail-closed                     |
| 运维               | Admin API Key / 会话                          | 各系统自身     | 密钥仅存服务端                                   |

### 四条不可协商的约束

1. **APP 身份唯一来源是 CP better-auth**：`sub = users.id`；业务/订阅外键禁止使用任何外部 IdP `sub`。
2. **管理后台保留 Cookie Session**；APP/设备使用非对称 JWT，三条通道互不越权。
3. **Casdoor 已废止**：不再作为 APP 入口或可选上游；企业 SSO 如需接入走通用 OIDC 并单独评审。
4. **禁止跨区多主**：identity/billing 单写区，业务库单主 + 只读副本。

### 设备唯一标识与设备注册（US-08）

设备注册 **≠** 用户登录。APP 首次启动即调 CP 注册设备，CP 分配终身稳定的 `deviceId`（`dev_` 不透明串，跨升级/重装不变），并签发设备令牌；用户登录后再由 `device_account_links` 记录历史登录账户、最后认证时间与登录态，由 `device_ruleset_history` 记录加入/退出的规则集。运营侧据此得到在线设备数、设备详情、历史规则集、历史登录账户。

设备注册不由认证服务承担：认证服务的 `Session` 是"登录会话"，游客态没有会话可挂靠；设备标识属台账语义，还要挂规则集与统计维度。

---

## 📦 当前业务范围

| 模块                                                          | 状态             | 说明                                                                                                     |
| ------------------------------------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------- |
| 后台管理（用户/角色/组织/OAuth/审计/设置/内容/邮件/短信）     | ✅ 已实现        | better-auth + shadcn/ui；菜单按权限点过滤                                                                |
| 后台 APP 业务域（A12 账号台账 / A13 账号详情 / A14 策略详情） | ✅ 已实现        | 服务端分页 + URL 状态；解绑 / 强制下线 / 停用三个写动作均落审计                                          |
| APP 业务 API（`/api/v1/**`）                                  | ✅ 22 条 / 8 组  | 设备 6、策略 7、规则 3、统计 2、隐私/诊断/通知/反馈 各 1                                                 |
| 后台 oRPC API（`/api/rpc/**`）                                | ✅ 87 条 / 10 域 | contract-first；Scalar 文档 `/api-docs`，OpenAPI 双快照纳入 CI 门禁                                      |
| 错误码目录                                                    | ✅ 113 条        | [`docs/contracts/errors/errors.yaml`](./docs/contracts/errors/errors.yaml) 唯一真源；响应统一 7 字段信封 |
| 设备注册与台账                                                | ✅ 已实现        | `devices` / `device_sessions` / `device_account_links`；设备令牌 `dst_` 由 CP 自签                       |
| 规则集与策略包                                                | ✅ 已实现        | 条目、网络策略、版本递增、Ed25519 签名包、应用回执                                                       |
| 统计上报（聚合 / k≥3 / 同意门禁）                             | ✅ 已实现        | 5 分钟桶、Top3000、`consentEpoch`；保留期 GC 任务待排期                                                  |
| 通知 / 反馈 / 诊断包                                          | ✅ 已实现        | `app_notifications` 按月分区、诊断包对象存储直传、幂等键 7 天                                            |
| 邮件管理                                                      | ✅ 已重构        | 健康概览、SMTP 通道、认证邮件场景/模板、统一投递轨迹；真实 Agent 邮箱 E2E；未验证账号显示“待邮箱验证”    |
| 短信                                                          | ✅ 已接入        | 阿里云短信网关；E2E 验证网关受理（`requestId`），最终回执按测试号白名单显式开启                          |
| 对象存储                                                      | ✅ COS / OSS     | Bun 原生 `bun:s3`；真实 COS/OSS 写入、预签名读取、删除与私有直读 403 已纳入 E2E                          |
| 数据面 worker                                                 | ✅ 已实现        | `bun run data-plane`（需 `--conditions=react-server`）                                                   |

承接裁定、逐册矩阵、决策记录、里程碑与测试矩阵：见 [**APP v2.0 对接方案**](./docs/requirements/app-v2-api-integration-plan.md)；错误码与签名规范见 [`docs/contracts/`](./docs/contracts/README.md)。

---

## 🛠️ 技术栈

| 维度          | 选型与版本                                                               |
| ------------- | ------------------------------------------------------------------------ |
| Runtime       | Bun ≥ 1.4.4（本地 `bun --bun`；Node 运行时亦受支持）                     |
| Framework     | Next.js 16.4.6（App Router + Server Actions）                            |
| React         | React 19.3                                                               |
| Language      | TypeScript 7.0.2                                                         |
| Lint / Format | Oxlint（`--deny-warnings`）+ Oxfmt + `@shadcn/lint` + react-doctor       |
| Validation    | Zod 4.6 + zod-compiler（AOT）                                            |
| Auth          | better-auth（APP JWT + 管理 Cookie）+ 设备令牌（`dst_`）；Casdoor 已废止 |
| ORM           | Drizzle ORM 0.45 + PostgreSQL                                            |
| i18n          | intlayer 9.8 + next-intl 4.15（zh-CN / zh-HK / en）                      |
| UI            | shadcn/ui + Tailwind CSS v4 + lucide-react                               |
| State         | Zustand v5 + TanStack Query v5                                           |
| API           | oRPC 2.0（contract-first）+ Scalar 文档 + OpenAPI 双快照                 |
| Editor        | Tiptap 3.34                                                              |
| Image / S3    | Bun 原生（`Bun.Image` / `bun:s3`）                                       |
| 监控          | 腾讯云 RUM（`aegis-web-sdk`）                                            |
| 时间          | 平台 `Intl` + dayjs                                                      |

---

## 🚀 快速开始

### 环境要求

- **Bun ≥ 1.4.4**（[安装指南](https://bun.sh)）
- **PostgreSQL ≥ 16**（推荐 17；分区表、`jsonb` 聚合与 `gen_random_uuid()` 均依赖 16+）
- 通用 OAuth/OIDC（企业 SSO）在后台 `oauth_providers` 表配置；Casdoor 不再作为入口

<details>
<summary>Windows 安装 PostgreSQL（winget，服务自启）</summary>

```powershell
winget install PostgreSQL.PostgreSQL.17 --silent --accept-package-agreements --accept-source-agreements `
  --override "--mode unattended --unattendedmodeui none --superpassword postgres --servicename postgresql-x64-17 --enable-components server,commandlinetools"
```

```powershell
$env:PGPASSWORD = "postgres"
& "C:\Program Files\PostgreSQL\17\bin\createdb.exe" -U postgres -h localhost open_template
```

`.env.local`：`DATABASE_URL=postgres://postgres:postgres@localhost:5432/open_template`

</details>

### 1. 安装与配置

```bash
git clone https://github.com/moatbit/cp.git
cd cp
bun install
cp .env.example .env.local
```

`.env.local` 至少需要：

```bash
# 数据库
DATABASE_URL=postgres://user:password@localhost:5432/open_template

# 后台/APP 身份源（better-auth）
BETTER_AUTH_SECRET=your-secret
BETTER_AUTH_URL=http://localhost:3000

# 可选上游 OAuth（在后台 oauth_providers 表配置，不在此写死）

# 对象存储（诊断包/规则包，可选）
# issue #179 起在 /admin/system?tab=storage 配置，凭据加密入库；
# 本地驱动仅使用 STORAGE_LOCAL_ROOT，不再依赖手写 S3_* 环境变量。
STORAGE_LOCAL_ROOT=./data/uploads
```

> `.env.local` 已在 `.gitignore`，切勿提交。凭据变更遵循"DB-first 双写"：`oauth_providers` 表行与 `.env` 必须同步。

### 2. 迁移与字典

```bash
bun run db:generate    # 生成迁移
bun run db:migrate     # 应用迁移（必须）
bun run intlayer:build # 字典构建产物（新增/修改 *.content.ts 后必跑）
```

### 3. 启动

```bash
bun run dev            # http://localhost:3000

# Windows 上 `bun --bun next dev` 若报 postcss 加载失败，改用 Node 运行时：
# node node_modules/next/dist/bin/next dev --port 3000
```

### 4. 管理员账号

```bash
bun run db:seed   # 等价于 bun run scripts/seed-admin.ts
```

默认凭据（可用 `ADMIN_EMAIL` / `ADMIN_PASSWORD` 覆盖）：`admin@local.dev` / `Admin12345!`
登录页 <http://localhost:3000/zh-CN/auth/sign-in> ，后台 <http://localhost:3000/zh-CN/admin> 。

### 5. 验证

```bash
bun run check          # 本地全链：格式 → lint → 字典 → 类型 → 测试 → 契约 → 构建
bun run check:ci       # CI 全链：额外跑 test:coverage + 单文件覆盖率门禁
bun run test:changed   # 仅跑改动相关测试
bun run test:e2e       # E2E（30s 超时；真实供应商用例按凭据/门禁启用）
```

### 6. 真实供应商 E2E

真实邮件、短信、对象存储测试使用受控测试凭据，凭据只从 `.env.local` / CI secrets 注入，不写入源码：

```bash
E2E_REAL_INBOX=1 bun test tests/e2e/real-email-inbox.spec.ts
bun test tests/e2e/smtp-management.spec.ts
bun test tests/e2e/sms-management.spec.ts
bun test tests/e2e/phone-number.spec.ts
bun test tests/e2e/storage-real.spec.ts
```

- 真实收信：注册、邮箱验证、密码重置、email OTP、magic link、删号；`agently-cli` 已授权专用 Agent 邮箱。
- 短信：验证阿里云网关返回 `requestId`；测试号白名单按设计关闭，最终回执需 `E2E_SMS_EXPECT_DELIVERY=1`。
- 对象存储：COS/OSS 真实写入、预签名读取、删除后 404、私有直链 403。
- 多区域/跨时区时间风险收集：<https://github.com/moatbit/cp/issues/203>。

> 真实收信用例与 `email-delivery` 的 Mailpit 用例不要在同一进程串行运行：后者会临时切换 active SMTP，可能导致真实收信超时。

---

## 📁 目录结构

```
src/
├── app/
│   ├── [locale]/              # 多语言路由（zh-CN / zh-HK / en）
│   │   └── admin/             # 后台管理界面（仅 admin 角色，按权限点过滤菜单）
│   └── api/
│       ├── rpc/               # 后台 oRPC 端点（87 条 / 10 域）
│       └── v1/(internal)/     # APP 业务 API（better-auth JWT / 设备令牌，22 条）
├── actions/                   # Server Actions（后台内部业务，统一 ActionResult）
├── server/                    # oRPC 内核：contracts / procedures / middlewares / app-rest
├── extensions/                # 业务扩展：app-accounts / devices / policies / entries /
│                              #   stats / diagnostics / notifications / rule-data
├── data/                      # DAL 层（server-only，keyset 分页 + 单 SQL 聚合）
├── lib/                       # 通用能力：contract（信封/错误目录/签名）/ auth / i18n / openapi
├── components/                # UI 组件（admin 原语 / semantic / shadcn）
├── stores/                    # Zustand
├── schemas/                   # Zod schemas
├── db/                        # Drizzle schema
└── config/                    # 路由与图标注册表
drizzle/                       # 数据库迁移（44 个，含按月分区与幂等 DDL）
docs/
├── 系统边界与认证纲领.md        # 组织级纲领
├── requirements/              # 需求设计 + APP v2.0 对接方案
├── contracts/                 # 错误码目录 / 信封 schema / 签名向量 / OpenAPI 快照
├── architecture/              # 统计数据处理与存储方案等
├── audit/                     # 审计报告与线上验收记录
├── deploy/                    # 反向代理体积上限、EdgeOne 缓存
└── 技术栈更新.md               # ADR
```

---

## 📝 核心命令

| 类别   | 命令                                                                                                                     |
| ------ | ------------------------------------------------------------------------------------------------------------------------ |
| 开发   | `bun run dev` · `bun run dev:clean` · `bun run build` · `bun run start`                                                  |
| 质量   | `bun run check`（本地全链）· `bun run check:ci`（CI 全链）· `bun run check:workspace`（只读检查）· `bun run typecheck`   |
| 测试   | `bun test` · `bun run test:changed` · `bun run test:coverage` · `bun run test:e2e` · `bun run test:browser`              |
| 覆盖率 | `bun run coverage:check:changed`（单文件：函数 100% / 行 > 90%）· `bun run coverage:check:all`                           |
| 契约   | `bun run ci:contracts`（错误目录 + oRPC 码 + 双 OpenAPI 快照 + 分区）· `bun run orpc:check` · `bun run openapi:generate` |
| 工具链 | `bun run format` · `bun run lint:fix` · `bun run jscpd` · `bun run check:tests` · `bun run i18n:validate`                |
| 数据库 | `bun run db:generate` · `bun run db:migrate` · `bun run db:seed` · `bun run db:studio` · `bun run db:push`（仅开发）     |
| 运行时 | `bun run data-plane`（数据面 worker）· `bun run email:worker`（邮件投递）                                                |
| 版本   | `bun run version:check` · `bun run release:version`（仅 CI 写入）                                                        |

## 🚢 构建与部署

```mermaid
graph LR
  Dev["本地 / PR"] -->|push| GH["GitHub Actions<br/>质量门禁"]
  Dev -->|push| CNB["CNB 云原生构建<br/>copy_moatbit/cp"]
  CNB -->|docker build| IMG["docker.cnb.cool<br/>web / migrate / worker"]
  IMG -->|SSH 槽位脚本| D1["deving 槽位<br/>appcp-cn-deving-01 :3012"]
  IMG -->|毕业晋升| DEV["appcp-cn-dev :3010"]
  D1 --> EO["腾讯云 EdgeOne<br/>CDN + WAF"]
  DEV --> EO
  EO -->|HTTPS| User["APP / 浏览器"]
```

| 环境        | 域名                                            | 端口 | 数据库             | 变更方式                                       |
| ----------- | ----------------------------------------------- | ---- | ------------------ | ---------------------------------------------- |
| deving 槽位 | `appcp-cn-deving-0N.api.18bit.cn`（首选 `-01`） | 3012 | `open_template_dN` | 按槽位镜像 tag 部署（`api_trigger_agent_env`） |
| dev         | `appcp-cn-dev.api.18bit.cn`                     | 3010 | `open_template`    | 仅接收毕业晋升（`api_trigger_promote_dev`）    |
| 正式        | —                                               | —    | —                  | 手动 SOP                                       |

要点：

- **CI 触发顺序**：GitHub merge 后镜像库 `copy_moatbit/cp` 的 main **不会自动前进**，必须 `api_trigger_sync_from_github` 同步，再触发 `api_trigger_promote_dev`（dev）/ `api_trigger_agent_env`（`env.SLOT=d1|d2|…` 槽位）；未同步时会用旧 `.cnb.yml` 构建——见 [`CNB 全流程操作手册`](./docs/后端全栈规划/CNB全流程操作手册.md)。
- **镜像与容器层必须落数据盘**（`/1db/docker`、`/1db/containerd`、`/1db/cp`），系统盘不得承载——见 [`服务器 Docker 部署方案`](./docs/后端全栈规划/服务器Docker部署技术调研与实施方案.md) §3.7。
- **体积红线在宿主判定**：`.cnb/deploy-remote.sh` 在 `docker pull` 后用 `docker image inspect` 实测，> 400 MB 直接失败（320 MB 告警）；CNB 侧不再设门禁阶段（平台性误报，见 `CHANGELOG.md`）。
- **部署后健康检查是 60×2 s 轮询**：容器 recreate 后首次响应需 10–20 s，单次 `curl` 会误判失败。
- **EdgeOne / WAF 请求体上限**：运维仅对 `/api/v1/rules`、`/api/rpc/*`、`/api/v1/stats/aggregate` 放开 **8 MB**（2026-11-24 实测：3 MiB 可达应用、7 MiB 返回 `413 EC-905` 契约信封、9 MiB 由边缘 413 空体拦截）。其余路径仍受 CDN 默认上限（1MB），详见 `moatbit/cp#161` 与 [`reverse-proxy-body-limits.md`](./docs/deploy/reverse-proxy-body-limits.md)。
- 缓存策略：在线 API 一律 `private, no-store`；只有签名快照/导出可 `public, immutable` 交给 CDN，见 [`edgeone-cache.md`](./docs/deploy/edgeone-cache.md)。
- 契约门禁随构建走：`bun run ci:contracts` 校验错误目录、oRPC 错误码字面量、双 OpenAPI 快照与分区表，快照不一致即失败。

---

## 🎯 工程约束

1. **测试优先**：RED → GREEN → REFACTOR；覆盖率 ≥ 85%（单文件：函数 100% / 行 > 90%）。
2. **拒绝重复造轮子**：better-auth / Drizzle / Oxlint / intlayer / oRPC 优先，禁 SaaS 商业平台依赖。
3. **保持先进**：最新稳定版；停更项目不参考。
4. **需求设计牵引**：先 `docs/requirements/*.md`，再代码。
5. **安全编码**：Zod 全量验证、最小权限、模糊错误信息、密钥只存服务端。
6. **提交前必须过门禁**：`bun run check`（本地全链）或 `bun run check:ci`（CI 全链）必须全绿，禁止 `--no-verify`。

完整规则：[`.trae/rules/项目规则.md`](./.trae/rules/项目规则.md)；AI 协作入口：[`AGENTS.md`](./AGENTS.md)。

---

## 🤖 AI 协作

任何 AI 工具进入本仓库，先读 [`AGENTS.md`](./AGENTS.md) → [`CLAUDE.md`](./CLAUDE.md)（Claude Code）→ [`.trae/rules/项目规则.md`](./.trae/rules/项目规则.md)，再按场景加载 [`.agents/skills/`](./.agents/skills/) 下的领域 skill。

### 协作方法论（默认顺序）

1. **先理解再动手**：读真实源码、现有测试、`docs/requirements/`；不凭记忆猜 API/版本。
2. **规格与设计先行**：先落需求/设计文档，再拆任务；涉及用户可见行为时同步三语文案。
3. **小步实施**：一次一个可验证切片；先 RED 再 GREEN，避免大爆炸重构。
4. **真实环境验收**：单测之外，邮件/短信/对象存储优先真实供应商；无凭据时明确标注限制，不伪造通过。
5. **独立审查**：功能完成后做 code review + 安全审查；发现跨模块问题先记录再统一修。
6. **交付可追溯**：设计文档、CHANGELOG、ADRs、验收记录与代码同批更新；提交前跑门禁。

### Skills 清单（按当前技术栈）

| 领域         | 首选 Skill                                                                                                                         | 适用场景                                                |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| 需求与设计   | `spec-driven-development` / `create-prd` / `documentation-and-adrs`                                                                | 新功能、规格澄清、设计文档、决策记录                    |
| 计划与拆分   | `planning-and-task-breakdown` / `incremental-implementation`                                                                       | 多文件改动、里程碑拆分、逐步交付                        |
| 测试驱动     | `tdd` / `test-driven-development`                                                                                                  | 新功能、Bug 修复、行为变更                              |
| 修 Bug       | `diagnosing-bugs` / `debugging-and-error-recovery`                                                                                 | 报错、回归、构建/测试失败                               |
| 认证与安全   | `better-auth-best-practices` / `better-auth-security-best-practices` / `jwt-security` / `two-factor-authentication-best-practices` | better-auth、JWT、2FA、会话与权限                       |
| 邮件/短信    | `email-and-password-best-practices` / `email-testing` / `agently-mail`                                                             | 认证邮件、模板、SMTP、真实 Agent 邮箱收信、短信网关验收 |
| 数据层       | `drizzle` / `postgresql-best-practices` / `postgresql-optimization` / `database-testing`                                           | schema、迁移、索引、查询、迁移回滚                      |
| API 契约     | `oRPC Getting Started` / `oRPC Procedure` / `oRPC Router` / `oRPC OpenAPI Getting Started` / `oRPC Testing & Mocking`              | oRPC contract-first、OpenAPI、procedure 测试            |
| 前端与 UI    | `shadcn` / `frontend-ui-engineering` / `ui-design` / `accessibility-testing` / `anti-ui-slop`                                      | shadcn/Tailwind 页面、交互、响应式、可访问性            |
| i18n         | `intlayer-usage` / `intlayer-next-js` / `next-intl-app-router`                                                                     | 字典、三语、locale 路由与格式化                         |
| 测试与验收   | `unit-testing` / `api-testing` / `playwright-automation` / `test-strategy` / `test-planning` / `test-reliability`                  | 单测、API/E2E、测试策略、稳定性与 flaky 治理            |
| 安全与审查   | `security-and-hardening` / `code-security` / `code-review` / `doubt-driven-development`                                            | 输入/鉴权/文件/查询、威胁建模、独立审查                 |
| 性能与可观测 | `performance-optimization` / `vercel-react-best-practices` / `observability-driven-testing`                                        | 慢查询、首屏、Core Web Vitals、trace/log 驱动测试       |
| 部署与运维   | `shipping-and-launch` / `test-environments` / `release-readiness`                                                                  | CNB/槽位、发布检查、回滚、环境隔离                      |
| 协作与上下文 | `using-agent-skills` / `context-engineering` / `grilling` / `project-distill-zh`                                                   | 选择 skill、上下文配置、方案压测、项目蒸馏              |

> 规则：**先读 skill 再执行**；skill 是方法输入，不替代项目规则。真实供应商测试必须使用受控凭据（`.env.local` / CI secrets），禁止把密钥写入源码或日志；无法真实执行时标注“未验证”，不得用 mock 冒充通过。

---

## ⚠️ 已知问题

- **EdgeOne 请求体上限 8 MB**（`moatbit/cp#161` 部分闭环）：运维已对 `/api/v1/rules`、`/api/rpc/*`、`/api/v1/stats/aggregate` 三条路径放开 8 MB，实测 3 MiB 可达应用、7 MiB 得 `413 EC-905` 契约信封、9 MiB 由边缘拦截；**其余路径仍受 CDN 默认上限（1MB）**（如 `/api/v1/diagnostics/bundles`，诊断包走预签名直传不受影响）。
- **限流为进程内滑动窗口**：多实例部署会成倍放大额度，需迁移到共享存储（Redis/Postgres）。
- **统计保留期无 GC 执行器**：`stats_periods` 只会写不会删，需补 worker；同时每次上传写 1 行 `operation_logs`，高 DAU 下审计表会放大，需降频或改为聚合指标。
- **`api_keys` 旧表未下线**（`#141`）：与 better-auth 的 `apikey` 表并存，删除前需确认无历史数据引用。
- Oxlint Type-Aware 规则（`oxlint-tsgolint`）仍为 alpha，类型感知能力由 `tsc --noEmit` 兜底。

---

## 📚 相关文档

- [系统边界与认证纲领](./docs/系统边界与认证纲领.md) — 名词、认证矩阵、红线、US-01~US-08
- [APP v2.0 对接方案](./docs/requirements/app-v2-api-integration-plan.md) — 承接矩阵、决策、里程碑、测试矩阵
- [契约目录](./docs/contracts/README.md) — 错误码 `errors.yaml`、信封 schema、Ed25519 签名向量、OpenAPI 快照
- [统计数据处理与存储方案](./docs/architecture/统计数据处理与存储方案.md) — 上传/存储/下载链路、容量预算、优化与升级路线
- [后台重构与升级方案](./docs/requirements/v2.0/后台重构与升级方案.md) — R1~R5 重构项、原语收敛与实施记录
- [v2.0 交付完成度审计](./docs/audit/v2.0-交付完成度审计-2026-11-21.md) — 页面/操作面/字段/数据库四维审计与 issue 台账
- [服务器 Docker 部署方案](./docs/后端全栈规划/服务器Docker部署技术调研与实施方案.md) — 存储落盘约束、槽位部署、迁移步骤
- [邮件管理模块重构设计](./docs/requirements/邮件管理模块重构设计.md) — 概览、SMTP、认证邮件、投递排查与验收
- [邮件投递日志列表页设计](./docs/requirements/邮件投递日志列表页设计.md) — 统一 outbox+delivery、筛选、详情时间线与脱敏
- [线上验收记录](./docs/audit/deving-01-e2e-2026-11-24.md) — 镜像 tag、探针结果、E2E 覆盖
- [docs/requirements/](./docs/requirements/) — 功能规格；[docs/技术栈更新.md](./docs/技术栈更新.md) — ADR
- [CHANGELOG.md](./CHANGELOG.md) — 版本变更

---

## 📄 许可证

业务代码保留所有权利，不对外授权；**非业务类通用能力/模块**按各自目录内的 `LICENSE` 声明单独开源（通常为 MIT）。
