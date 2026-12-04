---
name: project-distill-zh
description: 项目蒸馏（中文）— 帮助 AI Agent 和新人快速理解本项目架构、技术栈、约束、扩展点
when_to_use: AI Agent 进入项目时、首次接触项目时、需要快速建立项目全局认知时
---

# 项目蒸馏（中文）

## 1. 项目定位

**国际化 SaaS 业务系统**，基于 Bun + Next.js 16 + TypeScript 7 构建。

## 2. 核心架构（三层）

```
┌─────────────────────────────────────┐
│  UI 层（shadcn/ui + Tailwind v4）    │  src/app/ src/components/ src/stores/
├─────────────────────────────────────┤
│  业务逻辑层（Server Actions）         │  src/actions/
├─────────────────────────────────────┤
│  API 暴露层（oRPC，对外 REST）        │  src/server/
├─────────────────────────────────────┤
│  数据访问层（DAL）                   │  src/data/（import 'server-only'）
├─────────────────────────────────────┤
│  数据层（Drizzle + PostgreSQL）       │  src/db/schema/
└─────────────────────────────────────┘
```

## 3. 必读文档（按顺序）

1. [AGENTS.md](../../AGENTS.md) — AI 入口
2. [CLAUDE.md](../../CLAUDE.md) — Claude 补充
3. [.trae/rules/项目规则.md](../../.trae/rules/项目规则.md) — 完整规则
4. [docs/技术栈更新.md](../../docs/技术栈更新.md) — 架构决策
5. [docs/requirements/](../../docs/requirements/) — 功能规格

## 4. 关键约束（速记）

| 约束       | 选型                                                                                        |
| ---------- | ------------------------------------------------------------------------------------------- |
| Runtime    | Bun（`bun --bun`）                                                                          |
| Linter     | Oxlint（不用 ESLint）                                                                       |
| Formatter  | Oxfmt（不用 Prettier）                                                                      |
| 验证       | Zod 4 + zod-compiler AOT                                                                    |
| 认证       | better-auth + Casdoor OIDC                                                                  |
| i18n       | intlayer v9（翻译 + 路由，intlayerProxy prefix-all + Provider 链）+ next-intl（仅格式化层） |
| ORM        | Drizzle                                                                                     |
| UI         | shadcn/ui + Tailwind CSS v4 + lucide-react                                                  |
| State      | Zustand v5                                                                                  |
| API        | oRPC（contract-first）                                                                      |
| Image / S3 | Bun 原生                                                                                    |
| 监控       | 腾讯云 RUM                                                                                  |

## 5. 目录速查

| 路径                     | 用途                                                                      |
| ------------------------ | ------------------------------------------------------------------------- |
| `src/actions/`           | Server Actions（内部业务）                                                |
| `src/server/contracts/`  | oRPC contract 定义                                                        |
| `src/server/procedures/` | oRPC procedure 实现                                                       |
| `src/data/`              | DAL 层（import 'server-only'）                                            |
| `src/db/schema/`         | Drizzle Schema                                                            |
| `src/stores/`            | Zustand stores                                                            |
| `src/components/`        | UI 组件                                                                   |
| `src/lib/i18n/`          | locale 白名单 + next-intl 格式化层（locales / request / useAppFormatter） |
| `src/app/[locale]/`      | i18n 路由（intlayerProxy prefix-all）                                     |

## 6. 提交前 13 工序

详见 [.trae/rules/项目规则.md § 7.4](../../.trae/rules/项目规则.md#74-开发后提交前)。

## 7. 扩展点

| 需求         | 落点                                                                                                                     |
| ------------ | ------------------------------------------------------------------------------------------------------------------------ |
| 新增业务功能 | `docs/requirements/xxx.md` + `src/actions/` + `*.test.ts`                                                                |
| 新增对外 API | `src/server/contracts/` + `src/server/procedures/`                                                                       |
| 新增 DB 表   | `src/db/schema/` + `bun run db:generate` + `bun run db:migrate`                                                          |
| 新增字典     | `src/app/[locale]/*.content.ts`（`export default { key, content }`）+ `bun run intlayer:build` + `bun run i18n:validate` |
| 新增后台页面 | `src/app/[locale]/admin/**` + `src/actions/*.ts` + `src/data/*.ts`                                                       |
| 新增 Skill   | `.agents/skills/<domain>-skill/SKILL.md`                                                                                 |

## 8. 禁止事项

- ❌ 跳过 `AGENTS.md` 直接编码
- ❌ 跳过 TDD
- ❌ 用 ESLint / Prettier
- ❌ 用其他认证框架
- ❌ 引入 SaaS 商业平台
- ❌ 业务代码 import `faker`
- ❌ 手写 OpenAPI YAML
- ❌ 业务代码直接 import `@orpc/server`

## 9. 危险操作

`git commit` 必须用户授权；`git push --force` 等必须用户明确同意。
