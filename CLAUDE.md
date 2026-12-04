# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

> 本文件补充 [AGENTS.md](./AGENTS.md)，**专为 Claude Code 定制**。
> 通用 AI 规则见 AGENTS.md，完整项目规则见 [.trae/rules/项目规则.md](./.trae/rules/项目规则.md)。
> 项目为国际化 SaaS 模板：Bun ≥ 1.4.4 + Next.js 16 App Router + TypeScript 7 + Drizzle/PostgreSQL。

## 必读顺序

1. [AGENTS.md](./AGENTS.md) — 项目概览
2. [.trae/rules/项目规则.md](./.trae/rules/项目规则.md) — 完整规则
3. [.agents/skills/](./.agents/skills/) — 项目蒸馏 Skill
4. [docs/技术栈更新.md](./docs/技术栈更新.md) — 架构决策记录
5. [docs/requirements/](./docs/requirements/) — 功能规格

## 常用命令

```bash
bun install                                          # 依赖（bunfig: 新包冷却 7 天；@orpc 锁定官方源）
bun run dev                                          # intlayer watch + next dev（:3000）
bun run dev:clean                                    # 冷启动变慢时清 Turbopack 缓存
bun run build                                        # intlayer:build + next build

bun run test                                         # bun test src --isolate
bun test src/lib/auth/config.test.ts                 # 单文件
bun test src/lib/auth/config.test.ts -t "用例名"     # 单个用例
bun run test:changed                                 # 仅 git 变更文件（基线 HEAD~1）
bun run test:coverage && bun run coverage:check:changed  # 单文件门禁：函数 100% / 行 > 90%
bun run test:e2e                                     # tests/e2e（需 DB + 运行中的 dev server）
bun run test:browser                                 # Playwright

bun run lint                                         # Oxlint（0 error / 0 warning；issue #200 已清零）
bun run lint:fix
bun run lint:types                                   # 类型感知（oxlint-tsgolint）：advisory 报告；--gate 仅阻断缺陷类
bun run knip:check                                   # 死代码门禁
bun run format                                       # Oxfmt
bunx next typegen && bun run typecheck               # 完整类型门禁（先生成路由类型）
bun run check                                        # 13 工序增量检查（日常）
bun run check:ci                                     # 全量 + 覆盖率（上线/CI）

bun run intlayer:build                               # 改 *.content.ts 后必跑
bun run i18n:validate                                # 字典 key 唯一 + 三语奇偶
bun run orpc:check && bun run openapi:generate && bun run openapi:lint
bun run db:generate && bun run db:migrate            # 需 .env.local；只生成不 migrate = 未完成
bun run version:check                                # 版本单一来源校验
```

测试前置由 `bunfig.toml` 的 `[test] preload = ["./test-setup.ts"]` 注入：mock `server-only`、注册 happy-dom、兜底 `DATABASE_URL` / `BETTER_AUTH_SECRET`。不要在 `src/` 引用该文件。测试文件与被测文件同目录（`*.test.ts`），`bun run check:tests` 强制存在性。

## 架构总览

### 分层与请求流向

```
app/[locale]/**  (RSC 页面，仅渲染)
   ├─ 内部交互 → actions/        Server Actions（唯一允许 "use server" 的目录）
   └─ 外部 API → app/api/rpc/[[...rest]]/route.ts
                    ├─ RPCHandler      /api/rpc/<procedure 树>（内部 client.ts）
                    └─ OpenAPIHandler /api/rpc/<REST 契约>（对外 + Scalar 文档）
actions/ 与 data/ 之间：
   actions/ → data/   DAL（顶部 import "server-only"，每次查询自行鉴权，返回最小 DTO）
   data/    → db/     Drizzle + postgres-js 单例（src/db/index.ts）
server/  → procedures/ → middlewares/（auth → permission）→ data/
```

- `src/actions/`：Server Action 唯一落点；预期错误建模为返回值（`action-result.ts`），不 throw。
- `src/data/`：纯数据访问 + 授权，禁止业务规则；禁止把原始数据库行传给客户端组件。
- `src/server/`：oRPC 对外面。`context.ts` 定义 `Context`（user / authType / keyPermissions / requestId / ip）；`router.ts` 聚合 procedures 并 spread `internalAdminRouter`。业务代码禁止直接 import `@orpc/server`、`@orpc/contract`（Oxlint `no-restricted-imports`，豁免 `src/server/**`、route 挂载点、`lib/api`）。
- `src/extensions/`：模板层 ↔ 内部层边界。`contracts.ts` 定义扩展契约（导航、用户详情 tab），`internal/**` 实现，`*.ts` 为接线文件；开源导出面由占位替换保证编译完整。

### 认证（better-auth，双通道）

- 实例：`src/lib/auth/index.ts` — 进程级单例（globalThis Promise 缓存），`auth.api.getSession({ headers })` 是唯一 session 入口；配置工厂在 `config.ts`（纯函数，可独立测试）。
- OAuth 提供方唯一来源：DB `oauth_providers` 表（通用 OIDC/OAuth；Casdoor 已废止，不读环境变量）；构造期固化，**改动需重启进程**。
- 鉴权守卫：`src/lib/auth/guards.ts` 的 `resolveCaller` 从 DB 取实时角色/banned（不信会话快照）；`src/lib/auth/permissions.ts` + `src/lib/auth/api-key-permissions.ts` 管权限点。
- oRPC 双通道：`src/server/middlewares/index.ts` 先 session cookie，再 `Bearer` API Key（`resolveApiKeyActor`）；组织 Key 主体是租户，只能走 `organizationApi` 路由；`keyPermissions` 为 `null` 时 fail-closed。
- 用户资料/密码/角色变更审计由 `databaseHooks.user.update.after`（`src/lib/auth/audit-hooks.ts`）服务端兜底，不经 Server Action。

### i18n（intlayer 翻译 + next-intl 仅格式化）

- locale 唯一事实源：`intlayer.config.ts`（zh-CN 默认 / zh-HK / en，prefix-all）；客户端白名单在 `src/lib/i18n/locales.ts`，由 `i18n:validate` 防漂移。
- 文案：与组件共置的 `*.content.ts`，必须 `export default { key, content } satisfies Dictionary`，运行时读 `.intlayer/` 构建产物 → **改字典必须 `bun run intlayer:build`**。
- 路由：`src/proxy.ts` 导出 `intlayerProxy` 并叠加登录深链回跳（`sign-in-redirect` cookie）与 `x-request-pathname` 注入。`matcher` 有意排除 `api` / `api-doc`，不可收紧（见文件内注释）。
- 格式化：`next-intl` 只经 `src/lib/i18n/request.ts` + `useAppFormatter` 提供时区/货币/数字；禁止用它做翻译或 middleware。
- 无根 `app/layout.tsx`：404 走 `experimental.globalNotFound` + `src/app/global-not-found.tsx`。

### 质量门禁要点

- 提交前 13 工序（`.trae/rules/项目规则.md § 7.4`）；`bun run check` / `check:ci` 是其快捷入口。pre-commit 另有 staged lint/format、typecheck、`check:tests`、CHANGELOG 门禁、jscpd、i18n、orpc 检查。
- **CI 只做 PR 闸门（2026-12-01 极简版）**：唯一 workflow 为 `ci.yml`，只在 PR → main 跑一个 `Quality Gate`，仅含**锁文件安装 / Oxlint / `react-doctor@latest` / 本 PR 提交范围的 gitleaks**。全量测试、typecheck、knip、jscpd、i18n、oRPC、契约、OpenAPI、build 全部在本地 pre-commit / pre-push；覆盖率由 Codecov / Qlty 承担；Qlty 的 `qlty check` / `qlty fmt` 由 GitHub App 独立运行。semgrep 只在本地 pre-push。`release.yml` 在 push main 时发版。DeepSource 已移除；husky 可被 `--no-verify` / `HUSKY=0` 跳过，本地钩子是质量主防线。
- Oxlint 经 `jsPlugins` 挂载本地规则 `oxlint-plugins/custom-rules.js`（`custom/no-server-action-in-page`）与 `@shadcn/lint`（禁内联 style / 裸色 / 重整 shadcn 组件）。
- 单文件 ≤ 500 行、单函数 ≤ 70 行、圈复杂度 ≤ 10；覆盖率单文件函数 100% / 行 > 90%。
- 版本唯一来源 `version.json`；`package.json#version` 由发布流程同步，禁止双写。
- 部署：Vercel 用 Node 构建（`bun run intlayer:build && next build`），本地/容器用 Bun。

## 必用 Skill（按场景触发）

详见 [.trae/rules/项目规则.md § AI Skill 协作](./.trae/rules/项目规则.md#ai-skill-协作-v060-新增)。

| 用户说...     | 触发 Skill                                         |
| ------------- | -------------------------------------------------- |
| "写新功能"    | `tdd` / `test-driven-development`                  |
| "修 Bug"      | `diagnosing-bugs` / `debugging-and-error-recovery` |
| "重构"        | `code-simplification`                              |
| "性能问题"    | `performance-optimization`                         |
| "数据库优化"  | `postgresql-optimization`                          |
| "认证"        | `better-auth-best-practices` / `jwt-security`      |
| "安全审查"    | `TRAE-security-review` / `security-and-hardening`  |
| "部署"        | `shipping-and-launch` / `deploy-to-vercel`         |
| "TS 类型问题" | `typescript-best-practices`                        |

## 工作风格

- 使用 **简体中文** 沟通
- 代码注释使用 **TSDoc 风格**（与 JSDoc 兼容），描述必须中文
- 输出 **简明扼要**，避免冗余
- 主动输出 **Prompt 检查清单**（16 维）
- 主动建议 **重构**（单文件 > 500 行 / 单函数 > 70 行）

## 提交前自检（13 工序）

详见 [.trae/rules/项目规则.md § 7.4](./.trae/rules/项目规则.md#74-开发后提交前)。

## 禁止行为

- ❌ `git commit` 未经用户明确授权
- ❌ 跳过 `AGENTS.md` 直接编码
- ❌ 引入 SaaS 商业平台（除非明确接受）
- ❌ 引用停更的开源项目
- ❌ 业务代码 import `faker`
- ❌ 跳过 TDD 直接写实现
- ❌ 用 ESLint / Prettier / Biome（项目锁定 Oxlint + Oxfmt）
- ❌ 引入其他认证框架（better-auth 是唯一身份源；Casdoor 已废止）
- ❌ 引入其他 i18n 库（项目锁定 intlayer + next-intl）
- ❌ 引入其他 OpenAPI 生成器（项目锁定 oRPC）
- ❌ 业务代码直接 import `@orpc/server`（除 `src/server/` 下）
- ❌ 手写 shadcn 组件实现 / 手写内联 style / 裸色板类（走 CSS 变量与 Tailwind 语义类）

## 危险 Git 命令（必须用户授权）

- `git push --force` / `git push --force-with-lease`
- `git reset --hard`
- `git checkout .` / `git restore .`
- `git clean -f`
- `git branch -D`
- `git push` 到 main / master

## 故障排查顺序

1. 查 [AGENTS.md](./AGENTS.md) 是否已说明
2. 查 [项目规则](./.trae/rules/项目规则.md) 是否违反
3. 查 [docs/技术栈更新.md](./docs/技术栈更新.md) 是否已否决该方案
4. 查 `.agents/skills/` 是否有专项 Skill
5. 查 Bun / Next.js 官方文档（Next 16 与训练数据差异大，先读 `node_modules/next/dist/docs/`）
6. 问用户（不要猜测）

## 架构决策快速查询

| 版本   | 决策                                                                                                                                    |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| v0.9.0 | i18n 基础设施重构：intlayer v9（官方客户端链回归）+ intlayerProxy（prefix-all）路由 + next-intl 格式化层 + metadata/SEO 三语 + 门禁升级 |
| v0.8.0 | 后台数据驱动化：DAL 层落地 + 动态 OAuth（oauth_providers 表）+ 审计日志 hooks + 布局层 intlayer 字典                                    |
| v0.7.0 | better-auth 配置纯函数化（config.ts）+ 登录失败审计 + admin 插件（setUserPassword）                                                     |
| v0.5.0 | oRPC 替代 next-openapi-gen                                                                                                              |
| v0.4.0 | intlayer + 腾讯云 RUM（避免 Sentry）                                                                                                    |
| v0.3.0 | 避免 SaaS 平台依赖原则                                                                                                                  |
| v0.2.0 | better-auth + Casdoor                                                                                                                   |
| v0.1.0 | Oxlint + Oxfmt                                                                                                                          |
