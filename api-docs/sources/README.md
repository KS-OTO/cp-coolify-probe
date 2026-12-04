# api-docs/sources

一个 `<slug>.json` = 一个文档域（侧栏一项）。新增文档域就是新增一个文件，**不要改代码**。

- 文件名：`<slug>.json`，slug 为 `^[a-z][a-z0-9-]{2,31}$`
- 内容：OpenAPI 3.0/3.1 文档，`info.title` 作为展示名
- 自检：`bun run api-docs:validate`

标准见 [../../docs/API文档聚合接入规范.md](../../docs/API文档聚合接入规范.md)，目录说明见 [../README.md](../README.md)。
