# .agents/skills/ - 项目蒸馏 Skill 目录

> 本目录存放**项目蒸馏 Skill**——帮助 AI Agent 和新人快速理解项目架构、业务领域、实现模式、扩展点。
>
> Skill 命名规范：`项目名-领域-zh` / `项目名-领域-en` / 业务领域 skill（如 `auth-better-auth-skill`）

## 当前 Skill 索引

| Skill                | 用途                      | 何时使用                   |
| -------------------- | ------------------------- | -------------------------- |
| `project-distill-zh` | 项目蒸馏（中文）          | AI Agent 进入项目时        |
| `project-distill-en` | Project distill (English) | AI agents entering project |

## Skill 加载顺序

1. [AGENTS.md](../AGENTS.md) — AI 入口（必读）
2. [CLAUDE.md](../CLAUDE.md) — Claude Code 补充
3. 本目录 Skill — 按需加载
4. [docs/技术栈更新.md](../docs/技术栈更新.md) — 架构决策记录
5. [docs/requirements/](../docs/requirements/) — 功能规格

## Skill 创建规范

每个 Skill 目录包含 `SKILL.md`（必需）+ 若干参考文档（可选）：

```
.agents/skills/
├── README.md                          # 本文件
├── project-distill-zh/
│   └── SKILL.md
├── project-distill-en/
│   └── SKILL.md
└── <domain>-skill/
    ├── SKILL.md
    └── references/
        ├── architecture.md
        ├── examples.md
        └── pitfalls.md
```

## 业务领域 Skill（按需创建）

| 候选 Skill               | 触发时机            |
| ------------------------ | ------------------- |
| `auth-better-auth-skill` | 写认证代码时        |
| `orpc-contract-skill`    | 写 oRPC contract 时 |
| `intlayer-i18n-skill`    | 写多语言时          |
| `drizzle-schema-skill`   | 设计 DB schema 时   |
| `tiptap-editor-skill`    | 集成富文本时        |
| `bun-runtime-skill`      | 用 Bun 原生 API 时  |

## 参考资源

- [AGENTS.md](../AGENTS.md)
- [CLAUDE.md](../CLAUDE.md)
- [.trae/rules/项目规则.md](../.trae/rules/项目规则.md)
- [docs/技术栈更新.md](../docs/技术栈更新.md)
