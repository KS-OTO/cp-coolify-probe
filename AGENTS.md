# AGENTS.md - AI Agent 协作入口

> **2026-11-30 全局变更**：Casdoor 已废止；论坛/社区/Discourse 两版都不提供；APP 认证统一 CP better-auth（60 分钟 + `get-session` 滑动重签）；设备记录型号/类型。决策点：[cp#181 comment 7214648303](https://github.com/moatbit/cp/issues/181#issuecomment-7214648303)（Flutter SDK 弃用；论坛两版不提供；Casdoor 从未上线、无迁移）。详见 README 与项目规则。

> 本文件是**任何 AI Agent 进入本项目时必须先读**的入口文档。
>
> - Claude Code 需额外阅读 [CLAUDE.md](./CLAUDE.md)
> - 项目蒸馏 Skill 在 [.agents/skills/](./.agents/skills/) 目录
> - 完整项目规则在 [.trae/rules/项目规则.md](./.trae/rules/项目规则.md)

## 项目简介

**国际化 SaaS 业务系统**，基于 **Bun + Next.js 16 + TypeScript 7** 构建。

## 技术栈一览

| 维度               | 选型                                                                     |
| ------------------ | ------------------------------------------------------------------------ |
| Runtime            | **Bun ≥ 1.4.4**（`bun --bun`）                                           |
| Framework          | **Next.js 16.4.3**（App Router + Server Actions）                        |
| Language           | **TypeScript 7**                                                         |
| Linter / Formatter | **Oxlint** + **Oxfmt** + **@shadcn/lint**（设计系统 lint，经 jsPlugins） |
| Validation         | **Zod 4** + **zod-compiler**（AOT）                                      |
| Auth               | **better-auth**（唯一身份源；Casdoor 已废止） + **better-auth-ui**       |
| ORM                | **Drizzle** + **PostgreSQL**                                             |
| i18n               | **intlayer** + **next-intl**                                             |
| UI                 | **shadcn/ui**（`cn` 包类合并）+ **Tailwind CSS v4** + **lucide-react**   |
| State              | **Zustand v5**                                                           |
| API                | **oRPC**（contract-first）                                               |
| API 文档           | **Scalar**                                                               |
| Editor             | **Tiptap V3**                                                            |
| Image / S3         | **Bun 原生**（`Bun.Image` / `bun:s3`）                                   |
| 监控               | **腾讯云 RUM**（`aegis-web-sdk`）                                        |
| AI 翻译            | **DeepSeek v4-flash**                                                    |
| JWT                | **jose v6**                                                              |
| 时间               | **dayjs**                                                                |

## 七大核心原则

1. **测试优先（TDD）** — RED → GREEN → REFACTOR
2. **拒绝重复造轮子** — 成熟开源，Oxlint/Oxfmt/Zod+compiler/better-auth/intlayer+oRPC
3. **保持先进** — 最新稳定版，停更的不参考
4. **质量保证** — Oxlint 0 error/warning、覆盖率 ≥ 85%（**单文件：函数 100% / 行 > 90%**）、单文件 ≤ 500 行、代码重复率 ≤ 1.83%
5. **需求设计牵引** — 设计文档先于代码（`docs/requirements/*.md`）
6. **严格安全编码** — zod 验证、IP 检查、最小权限、模糊错误信息
7. **不要遗漏** — 16 维 Prompt 检查清单 + 功能/字段索引

## 必读清单（按顺序）

1. [AGENTS.md](./AGENTS.md) — 本文件
2. [CLAUDE.md](./CLAUDE.md) — Claude Code 专用
3. [.trae/rules/项目规则.md](./.trae/rules/项目规则.md) — 完整规则
4. [.agents/skills/](./.agents/skills/) — 项目蒸馏 Skill
5. [docs/技术栈更新.md](./docs/技术栈更新.md) — 架构决策记录（ADR）
6. [docs/requirements/](./docs/requirements/) — 功能规格

## AI Skill 触发矩阵

详见 [.trae/rules/项目规则.md § AI Skill 协作](./.trae/rules/项目规则.md#ai-skill-协作-v060-新增)。

| 写代码                       | 修 Bug            | 数据库                    | 安全                     | 部署                  |
| ---------------------------- | ----------------- | ------------------------- | ------------------------ | --------------------- |
| `tdd`                        | `diagnosing-bugs` | `drizzle`                 | `security-and-hardening` | `shipping-and-launch` |
| `incremental-implementation` | `TRAE-debugger`   | `postgresql-optimization` | `jwt-security`           | `deploy-to-vercel`    |

## 强制约束

- **必须先读 AGENTS.md** 才能编码
- **必须 TDD** 写新功能（RED → GREEN → REFACTOR）
- **必须跑 13 工序** 才能提交（详见项目规则 § 7.4）
- **必须用 Zod** 验证输入（zod-compiler AOT 编译）
- **必须用 Bun 原生** S3/Image（不引入 sharp / @aws-sdk）
- **必须用 better-auth 作为唯一身份源**（Casdoor 已废止，不再作为 APP 入口或可选上游）
- **必须用 intlayer** 翻译 + **next-intl** 格式化
- **字典变更后必须 `bun run intlayer:build`**（官方 `useIntlayer` 读取构建产物 `.intlayer/`，未构建将导致运行时报错）；再跑 `bun run i18n:validate` 校验 key 唯一与三语奇偶
- **必须用 oRPC** 暴露 API（不手写 OpenAPI）
- **必须** 版本号只改 `version.json`（唯一来源；合并 main 由 CI 自动 +1 patch，`package.json#version` 由发布流程同步，禁止人工双写）
- **禁止** SaaS 商业平台（除非明确接受）
- **禁止** 停更的开源项目
- **禁止** 业务代码 import `faker`
- **禁止** 跳过 13 工序提交

## 目录结构

```
src/
├── actions/        # Server Actions（内部业务）
├── server/         # oRPC（对外 REST API）
├── data/           # DAL 层（import 'server-only'）
├── components/     # UI 组件
├── lib/            # 工具库
│   └── i18n/       # locale 白名单 + next-intl 格式化层（locales / request / useAppFormatter）
├── stores/         # Zustand stores
├── schemas/        # zod schemas
└── app/            # Next.js App Router
    └── [locale]/   # i18n 路由（zh-CN / zh-HK / en）
```

## 关键命令

```bash
bun run dev               # 开发
bun run build             # 构建
bun run test              # 测试
bun run test:coverage     # 测试 + 覆盖率（产出 coverage/lcov.info）
bun run coverage:check:changed  # 单文件覆盖率门禁：函数 100% / 行 > 90%（改动文件，issue #36）
bun run coverage:check:all      # 仓库级单文件覆盖率报告（存量收口用）
bun run lint              # Oxlint
bun run format            # Oxfmt
bun run typecheck         # tsc --noEmit
bun run intlayer:build    # 生成 intlayer 字典（新增/修改 *.content.ts 后必跑）
bun run openapi:generate  # oRPC → OpenAPI
bun run orpc:check        # contract 一致性
bun run version:check     # 版本一致性校验（单一来源 / 格式 / 生成物同步）
bun run release:version   # 版本发布（CI 唯一写入者：打 tag + GitHub Release；本地仅 --dry-run 有意义）
bun run db:generate       # drizzle 迁移生成
bun run db:migrate        # drizzle 应用迁移
```

## 沟通风格

- **简体中文** 响应（技术名词保留英文）
- 代码注释使用 **TSDoc 风格**（与 JSDoc 兼容）
- 简明扼要，避免冗余
- 主动输出 **Prompt 检查清单**（16 维）
- 主动维护文档与代码一致性

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
