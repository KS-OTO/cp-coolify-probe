import { APP_VERSION } from "@/lib/version";
/**
 * OpenAPI spec 根元数据单一来源（W11：generate.ts 与 OpenAPIReferenceHandlerPlugin 共用）。
 *
 * 用户故事：作为 API 调用开发者，我希望无论从构建产物还是运行时文档入口
 * 拿到的 spec 完全一致，以便文档永不出现两套口径（US-API-01）。
 */
import { OPENAPI_SECURITY_SCHEMES } from "@/server/contracts/security";
import { BUSINESS_ERROR_STATUS_MAP, commonErrors } from "@/server/schemas/common";

/**
 * 错误码总表 markdown（从 commonErrors + BUSINESS_ERROR_STATUS_MAP 派生——
 * 单一来源：错误码新增/变更时本表自动同步，杜绝文档漂移）。
 *
 * @returns GFM 表格字符串（Scalar 首页渲染）
 */
function buildErrorTableMarkdown(): string {
  const commonStatus: Record<string, number> = {
    BAD_REQUEST: 400,
    VALIDATION_ERROR: 400,
    UNAUTHORIZED: 401,
    FORBIDDEN: 403,
    NOT_FOUND: 404,
    CONFLICT: 409,
    RATE_LIMITED: 429,
    INTERNAL_ERROR: 500,
  };
  const rows = Object.entries(commonErrors).map(([code, def]) => {
    const status = commonStatus[code] ?? BUSINESS_ERROR_STATUS_MAP[code] ?? 500;
    return `| \`${code}\` | ${status} | ${def.message} |`;
  });
  return ["| 错误码 | HTTP | 说明 |", "| --- | --- | --- |", ...rows].join("\n");
}

/**
 * 文档首页 markdown（owner 对标腾讯云/火山引擎文档结构：简介 / 调用方式 /
 * 认证 / 公共参数 / 返回结构 / 错误码总表——US-API-01「首次接入零问询」）。
 *
 * @returns GFM 文本（Scalar 首页渲染；语言遵循 W17 仅中文）
 */
function buildInfoDescription(): string {
  return [
    "CP 面板业务 API。oRPC contract-first 自动生成，本页为全部接口的公共约定总览。",
    "",
    "## 1. 调用方式",
    "",
    "- **Base URL**：`/api/rpc`（相对当前站点 origin，见上方 servers）",
    "- **协议**：HTTPS，请求/响应均为 `application/json`",
    "- **方法**：查询用 `GET`，写入用 `POST`/`PATCH`/`PUT`/`DELETE`（语义见各操作）",
    "- **分页约定**：入参 `page`（从 1 起）/ `pageSize`（≤100）→ 出参 `{ items, total, page, pageSize }`",
    "- **批量操作**：≤50 条/批，逐条审计",
    "",
    "## 2. 认证",
    "",
    "| 方式 | 凭证获取 | 携带方式 | 适用 |",
    "| --- | --- | --- | --- |",
    "| `cookieAuth` | 管理员登录 CP 面板（浏览器自动携带，HttpOnly） | Cookie（同源自动） | 浏览器/同源调用 |",
    "| `apiKeyAuth` | 登录后经 `POST /api-keys` 签发（明文仅返回一次） | `Authorization: Bearer <key>` | 服务端/脚本调用 |",
    "| Casdoor JWT（规划态） | App 端 Casdoor 登录 | `Authorization: Bearer <JWT>` | App 端（绑定 cp#107 路线 A） |",
    "",
    "三套身份不得混用（纲领红线）：Casdoor `sub`（App 用户）/ `users.id`（CP 管理员）/ API Key 各自独立。",
    "标注「公开」的端点无需任何认证；其余操作须携带上述任一凭证，且多数需要对应权限点（见各操作 description）。",
    "",
    "## 3. 公共参数",
    "",
    "| 参数 | 位置 | 说明 |",
    "| --- | --- | --- |",
    "| `page` | query | 页码，从 1 起，默认 1 |",
    "| `pageSize` | query | 每页条数，默认 20，上限 100 |",
    "| `keyword` | query | 关键词筛选（语义见各操作） |",
    "| `id` | path | 资源 ID（Nano ID，21 字符，URL-safe） |",
    "",
    "## 4. 返回结构",
    "",
    "- 列表类：`{ items, total, page, pageSize }`",
    "- 操作类：资源 DTO 或 `{ ok: true }` / `{ id }` / `{ deleted: true }`（见各操作响应 schema）",
    "- 时间字段：ISO 8601 UTC 字符串（`2026-01-15T08:30:00Z`）",
    "- ID：Nano ID 21 字符（URL-safe，无自增序列暴露）",
    "",
    "## 5. 错误处理",
    "",
    "错误响应统一为 `{ code, message }`（message 已模糊化，不泄露内部细节）。",
    "每个操作的响应区列出其可能错误码及 HTTP 状态映射；全局错误码总表：",
    "",
    buildErrorTableMarkdown(),
    "",
    "`VALIDATION_ERROR` 为业务规则校验失败（与框架入参校验 `BAD_REQUEST` 区分）；",
    "被限流时返回 `RATE_LIMITED`（429），请按 `Retry-After` 退避重试。",
    "",
    "## 6. 限流与幂等",
    "",
    "- 全局限流 100 req/min（按用户/Key/IP），敏感操作另有专用配额",
    "- 批量与上报类操作支持幂等重试；写操作请勿盲目重试（见各操作 description 的幂等说明）",
    "",
    "## 7. 多语言",
    "",
    "接口文档面向开发者提供中文（当前）；`message` 字段为服务端生成的中文模糊文案。",
  ].join("\n");
}

/**
 * 构建 spec 根字段（info/servers/tags/components.securitySchemes）。
 *
 * @returns OpenAPI base 对象（generator `base` 与 plugin `spec().base` 共用）
 */
export function buildSpecBase() {
  return {
    info: {
      title: "Open Template Base API",
      // 版本号唯一来源 version.json（经 src/lib/version.ts 读取；禁止硬编码）
      version: APP_VERSION,
      license: { name: "MIT", identifier: "MIT" },
      description: buildInfoDescription(),
    },
    // US-API-04（F-07）：servers 指向真实挂载前缀 /api/rpc（OpenAPIHandler prefix），
    // 相对 URL 随部署 origin 自适应（Scalar 官方 preview 部署建议）
    servers: [{ url: "/api/rpc", description: "业务 API（相对 origin，随部署环境自适应）" }],
    // W5/F-03：tag 分组释义（管理面归属标注——F-10 文档位补偿）
    tags: [
      { name: "users", description: "用户管理（管理面，权限点 users.*，含批量与伪装登录）" },
      { name: "roles", description: "角色与权限树（管理面，权限点 roles.*）" },
      { name: "organizations", description: "组织架构（管理面，权限点 organizations.*）" },
      {
        name: "oauth",
        description: "OAuth 提供方与外部角色映射（管理面；public-providers 除外——登录页公开）",
      },
      { name: "audit", description: "审计日志查询（管理面，权限点 audit.*，只读）" },
      { name: "api-keys", description: "API Key 自助管理（本人）与管理员全平台视图" },
      { name: "profile", description: "当前用户自助（资料/密码/会话/注销）" },
      { name: "notifications", description: "站内通知（本人读/写；send 为管理员发送）" },
      { name: "system", description: "系统状态与参数（health 公开；version/settings 管理面）" },
      {
        name: "content",
        description:
          "运营内容：banners/announcements 公开读（APP 端消费），admin/* 管理面（content.manage）",
      },
      {
        name: "content-admin",
        description: "运营内容管理面（banners/announcements 写操作，权限点 content.manage）",
      },
      {
        name: "organization-api",
        description: "组织 API Key 通道（仅 apiKeyAuth；组织级数据边界）",
      },
      {
        name: "rule-data",
        description:
          "用户规则数据（管理面，权限点 internal:rule-data:read|manage，fail-closed）；App 端五端点文档独立入口 /api/v1/docs",
      },
    ],
    // W2/R7：认证方案单一来源（contracts/security.ts）
    components: { securitySchemes: OPENAPI_SECURITY_SCHEMES },
  };
}
