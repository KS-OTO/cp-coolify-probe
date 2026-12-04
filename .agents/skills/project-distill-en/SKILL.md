---
name: project-distill-en
description: Project distill (English) — Help AI agents and new developers quickly understand project architecture, tech stack, constraints, and extension points
when_to_use: When AI agents enter the project, when first-time developers onboard, when you need to quickly build a holistic understanding
---

# Project Distill (English)

## 1. Project Positioning

**International SaaS business system**, built on **Bun + Next.js 16 + TypeScript 7**.

## 2. Core Architecture (Three-layer)

```
┌─────────────────────────────────────┐
│  UI layer (shadcn/ui + Tailwind v4)  │  src/app/ src/components/ src/stores/
├─────────────────────────────────────┤
│  Business logic (Server Actions)      │  src/actions/
├─────────────────────────────────────┤
│  API exposure layer (oRPC, REST)     │  src/server/
├─────────────────────────────────────┤
│  Data Access Layer (DAL)             │  src/data/ (import 'server-only')
├─────────────────────────────────────┤
│  Data layer (Drizzle + PostgreSQL)   │  src/db/schema/
└─────────────────────────────────────┘
```

## 3. Required Reading (in order)

1. [AGENTS.md](../../AGENTS.md) — AI entry point
2. [CLAUDE.md](../../CLAUDE.md) — Claude supplement
3. [.trae/rules/项目规则.md](../../.trae/rules/项目规则.md) — Full rules
4. [docs/技术栈更新.md](../../docs/技术栈更新.md) — Architecture decisions
5. [docs/requirements/](../../docs/requirements/) — Feature specs

## 4. Key Constraints (cheat sheet)

| Constraint | Choice                                                                                                                |
| ---------- | --------------------------------------------------------------------------------------------------------------------- |
| Runtime    | Bun (`bun --bun`)                                                                                                     |
| Linter     | Oxlint (NOT ESLint)                                                                                                   |
| Formatter  | Oxfmt (NOT Prettier)                                                                                                  |
| Validation | Zod 4 + zod-compiler AOT                                                                                              |
| Auth       | better-auth + Casdoor OIDC                                                                                            |
| i18n       | intlayer v9 (translation + routing via intlayerProxy prefix-all + Provider chain) + next-intl (formatting layer only) |
| ORM        | Drizzle                                                                                                               |
| UI         | shadcn/ui + Tailwind CSS v4 + lucide-react                                                                            |
| State      | Zustand v5                                                                                                            |
| API        | oRPC (contract-first)                                                                                                 |
| Image / S3 | Bun native                                                                                                            |
| Monitoring | Tencent Cloud RUM                                                                                                     |

## 5. Directory Quick Reference

| Path                     | Purpose                                                                             |
| ------------------------ | ----------------------------------------------------------------------------------- |
| `src/actions/`           | Server Actions (internal business)                                                  |
| `src/server/contracts/`  | oRPC contract definitions                                                           |
| `src/server/procedures/` | oRPC procedure implementations                                                      |
| `src/data/`              | DAL layer (`import 'server-only'`)                                                  |
| `src/db/schema/`         | Drizzle Schema                                                                      |
| `src/stores/`            | Zustand stores                                                                      |
| `src/components/`        | UI components                                                                       |
| `src/lib/i18n/`          | Locale whitelist + next-intl formatting layer (locales / request / useAppFormatter) |
| `src/app/[locale]/`      | i18n routes (intlayerProxy prefix-all)                                              |

## 6. Pre-commit 13-step Check

See [.trae/rules/项目规则.md § 7.4](../../.trae/rules/项目规则.md#74-开发后提交前).

## 7. Extension Points

| Need                 | Location                                                                                                                 |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| New business feature | `docs/requirements/xxx.md` + `src/actions/` + `*.test.ts`                                                                |
| New external API     | `src/server/contracts/` + `src/server/procedures/`                                                                       |
| New DB table         | `src/db/schema/` + `bun run db:generate` + `bun run db:migrate`                                                          |
| New dictionary       | `src/app/[locale]/*.content.ts` (`export default { key, content }`) + `bun run intlayer:build` + `bun run i18n:validate` |
| New Skill            | `.agents/skills/<domain>-skill/SKILL.md`                                                                                 |

## 8. Prohibited

- ❌ Skip `AGENTS.md`
- ❌ Skip TDD
- ❌ Use ESLint / Prettier
- ❌ Use other auth frameworks
- ❌ Introduce SaaS commercial platforms
- ❌ Import `faker` in business code
- ❌ Hand-write OpenAPI YAML
- ❌ Business code directly import `@orpc/server`

## 9. Dangerous Operations

`git commit` requires user authorization; `git push --force` requires explicit user consent.
