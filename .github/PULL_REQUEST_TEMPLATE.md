<!--
本 PR 模板与 .github/workflows/pr-title.yml + ci.yml 协同：

  - 标题必须遵循 Conventional Commits（被 PR Title Lint 检查强制）
    允许前缀：feat / fix / refactor / perf / docs / test / build / ci / chore / style / revert
    作用域可选：(auth) (i18n) (data) (ui) (api) (deps) (release) ...
    标题总长 ≤ 72 字符
  - 至少一个 area label（由 .github/labeler.yml 自动按路径打）
  - 必须挂上"测试清单"中至少一项
  - 关联 issue / ADR 必填
  - 破坏性变更（schema / 接口 / env）必须显式标注（labeler 会自动打 breaking-change）

填写指南：
  1. 把不适用整段删除；不要保留空复选框
  2. 截图/录屏：UI 变更必填；后端/Docs 可填 n/a
  3. 若无关联 issue，写明动机与替代方案
-->

## 变更类型（type / scope）

<!-- 例：feat(auth): 接入 OIDC 设备码流 -->

## 关联 Issue / ADR

<!-- Fixes #123 / Refs #456 / ADR-007 -->

## 改动摘要（不超过 5 行）

-

## 影响面（影响哪些模块 / 接口 / 表）

<!-- 例：src/data/users.ts、POST /api/auth/sign-in、users.role 字段加枚举值 -->

## 风险评估

- [ ] 破坏性（schema / API / 环境变量 / RBAC）→ 必须在下方"破坏性变更"详写
- [ ] 性能回归风险（next 路由 / 关键路径）
- [ ] 国际化（intlayer 字典）→ 需 `bun run intlayer:build` + 三语齐偶
- [ ] 数据库迁移（drizzle）→ 需 `bun run db:generate` + 配套回滚 SQL
- [ ] OpenAPI / oRPC 契约变更 → 需 `bun run openapi:generate` 通过
- [ ] 依赖升级（major）→ 需在 description 列 BREAKING CHANGES
- [ ] secrets 轮换 → 需在部署手札中说明

## 破坏性变更（如有）

<!-- 列出哪些调用方需配合、迁移窗口、是否启用 feature flag -->

## 测试清单（必选 ≥1）

- [ ] 已加单元测试（`*.test.ts`）
- [ ] 已加组件测试（`*.test.tsx`）
- [ ] 已加 e2e 测试（`tests/browser-e2e/`）
- [ ] 已加可访问性扫描（axe-core 已在 `tests/browser-e2e/a11y.spec.ts`）
- [ ] 本地 `bun run check:ci` 全绿
- [ ] 覆盖率 ≥ 85% 阈值

## UI 截图 / 录屏（UI 变更必填）

<!-- !截图、动图或 n/a -->

## 部署/回滚说明

- 部署前置：
- 回滚方案：
- 监控告警：

## 评审 checklist（Reviewer 关注）

- [ ] 类型 / 边界 / null 兜底
- [ ] RBAC / 权限矩阵（`src/lib/auth/`、`src/data/`、`src/actions/`）
- [ ] SQL 拼装必须是 drizzle 表达式（禁止 `${}` 拼接）
- [ ] HTML 注入面（`src/lib/email/`、`src/components/content/`）
- [ ] i18n key 命名一致 / 三语齐偶
- [ ] 文件 ≤ 500 行 / 单测覆盖
