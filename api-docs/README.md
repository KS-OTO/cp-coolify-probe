# api-docs — 外部项目 API 文档投递区

本目录只做一件事：**收集其它业务项目提交的 OpenAPI 契约**，由本平台统一渲染到文档站的侧栏文档切换器里。

| 你要做的       | 位置 / 命令                                                   |
| -------------- | ------------------------------------------------------------- |
| 读接入标准     | [docs/API文档聚合接入规范.md](../docs/API文档聚合接入规范.md) |
| 提交一个文档域 | 新建 `api-docs/sources/<slug>.json`（一个文件 = 一个文档域）  |
| 本地自检       | `bun run api-docs:validate`                                   |

## 约定

- **文件名就是 slug**：`<slug>.json`，slug 为 `^[a-z][a-z0-9-]{2,31}$`，合入后不可更改（改了等于换 URL）。
- 一个文件只放**一个** OpenAPI 3.0/3.1 文档，禁止外链 `$ref`、禁止把多项目塞进同一文件。
- 展示名取 `info.title`，排序与分组由平台侧处理，接入方不要新增平台字段。
- `spec` 随代码生成，不要手改生成物；生成方式见规范 §6。

## 门禁

`bun run api-docs:validate` 是 CI 的必过项（`scripts/check-api-docs-sources.ts`）。它只校验已提交的文件：

- 阻断（合并前必须修）：文件名/slug 格式、BOM、>2 MB、顶层版本、`info.title`/`info.version`、`servers[0].url`、
  操作缺 `summary`/`operationId`、`operationId` 重复、外链 `$ref`、可执行 HTML 标签、`security` 引用未声明 scheme。
- 提示（不阻断）：缺 `info.description`、操作未声明 `security`、HTML 排版标签、跨文件 `title`/`operationId` 重名。
