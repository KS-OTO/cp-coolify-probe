/**
 * App REST API（/api/v1）OpenAPI spec 根元数据（内部层，单一来源）。
 *
 * 消费方：/api/v1 挂载点 OpenAPIReferenceHandlerPlugin（运行时 spec + Scalar UI）。
 * 与管理面 spec（src/lib/openapi/spec-base.ts）分离的原因：
 * - 通道不同：管理面 RPC/REST 同源 /api/rpc；App REST 契约 path 自带 /api/v1 前缀
 *   （D-4），servers 不能重复挂前缀 → 独立 spec 独立 servers；
 * - 认证不同：管理面双通道（cookie + API Key）；App 面为 better-auth JWT Bearer
 *   （路线 A，cp#107/#110）。
 * W17：文档内容语言遵循项目约定（中文）。
 */
import { APP_VERSION } from "@/lib/version";
import { APP_REST_MAX_BODY_SIZE } from "@/server/security-plugins";

/** 请求体上限（MiB，随 `APP_REST_MAX_BODY_SIZE` 同步；文档展示用） */
const APP_BODY_LIMIT_MIB = APP_REST_MAX_BODY_SIZE / (1024 * 1024);

/** App JWT scheme 名（better-auth 自签，sub=users.id） */
export const SECURITY_APP_JWT = "appJwtAuth" as const;

/** 设备通道 scheme 名（不透明令牌，非 JWT；C-39/C-40） */
export const SECURITY_DEVICE_TOKEN = "deviceTokenAuth" as const;

/** App 面安全方案（与管理面 OPENAPI_SECURITY_SCHEMES 无交集，防误用混用——纲领红线） */
export const APP_SECURITY_SCHEMES = {
  [SECURITY_APP_JWT]: {
    type: "http",
    scheme: "bearer",
    bearerFormat: "JWT",
    description:
      "better-auth 签发的 App 用户 JWT（Authorization: Bearer；本地 JWKS 验签，sub=users.id）",
  },
  [SECURITY_DEVICE_TOKEN]: {
    type: "http",
    scheme: "bearer",
    bearerFormat: "opaque",
    description:
      "设备令牌（Authorization: Bearer dst_…；匿名登记签发，sha256 入库，吊销即时生效；不是 JWT，无 jti/JWKS 轮换）",
  },
} as const;

/**
 * App REST 域错误码总表 markdown（规则数据 + 设备域状态映射派生，防文档漂移）。
 *
 * @returns GFM 表格字符串
 */
function buildAppErrorTableMarkdown(): string {
  const statusMap: Record<string, number> = {
    UNAUTHORIZED: 401,
    FORBIDDEN_BANNED: 403,
    NOT_FOUND: 404,
    VALIDATION_ERROR: 422,
    QUOTA_EXCEEDED: 422,
    RATE_LIMITED: 429,
    STORAGE_UNAVAILABLE: 503,
    PROOF_INVALID: 401,
    PROOF_EXPIRED: 401,
    PROOF_REPLAYED: 409,
    DEVICE_STATE_FORBIDDEN: 403,
    LINK_CONFLICT: 409,
  };
  return [
    "| 错误码 | HTTP | 说明 |",
    "| --- | --- | --- |",
    ...Object.entries(statusMap).map(([code, status]) => {
      const def = ruleDataErrorMessages[code] ?? deviceErrorMessages[code];
      return `| \`${code}\` | ${status} | ${def} |`;
    }),
  ].join("\n");
}

/** 域错误码说明（与 contracts.ts ruleDataErrors 同源维护；此处独立成表避免循环依赖） */
const ruleDataErrorMessages: Record<string, string> = {
  UNAUTHORIZED: "未登录或凭证无效",
  FORBIDDEN_BANNED: "账号已禁用",
  NOT_FOUND: "资源不存在（越权时模糊返回）",
  VALIDATION_ERROR: "输入校验失败",
  QUOTA_EXCEEDED: "文件数已达配额上限",
  RATE_LIMITED: "触发限流",
  STORAGE_UNAVAILABLE: "存储暂不可用",
};

/** 设备域错误码说明（与 devices/contracts.ts 同源维护；C-39/C-40） */
const deviceErrorMessages: Record<string, string> = {
  PROOF_INVALID: "deviceProof 验签失败或格式非法",
  PROOF_EXPIRED: "deviceProof 时间戳超出 ±300s 窗口",
  PROOF_REPLAYED: "deviceProof nonce 已使用（重放）",
  DEVICE_STATE_FORBIDDEN: "设备状态或密钥不允许该操作",
  LINK_CONFLICT: "设备已被其他账号绑定",
};

/**
 * 构建 spec `info.description`（公共约定总览 + 域错误码总表）。
 *
 * @returns Markdown 文本
 */
function buildAppDescription(): string {
  return [
    "App 端业务 REST API（设备 / 规则条目 / 防护方案 / 网络策略 / 统计 / 通知 / 反馈 / 诊断）。oRPC contract-first 自动生成，本页为全部接口的公共约定总览；逐接口的入参、出参与错误以各操作 description 为准。",
    "",
    "## 1. 调用方式",
    "",
    "- **Base URL**：`/api/v1`（相对当前站点 origin；契约 path 已含此前缀，见上方 servers）",
    `- **协议**：HTTPS；请求体 \`application/json\`，**上限 ${APP_BODY_LIMIT_MIB} MiB**（\`APP_REST_MAX_BODY_SIZE\`，全端点统一前置闸门，与业务校验无关）`,
    `- **超限行为**：请求体 > ${APP_BODY_LIMIT_MIB} MiB 在进入业务前即返回 **413 \`EC-905\`**（7 字段契约信封，\`data.reason = "body_too_large"\`；与诊断包 413 \`EC-76\` 业务体积上限是两个不同码），客户端压缩/分片后即可重试，但不应原样重传同一请求体`,
    "- **端点内限制**：更小的字段/集合上限（如反馈 1000 字、诊断单次 1 个包）按各自契约返回 422 校验错误；诊断包本体经 S3 直传，不计入上述请求体上限",
    '- **版本头**：`X-API-Version: 2`（v2.0 客户端固定发送）。除 `/api/v1/docs` 外**每个请求必须携带**，缺失或取值 `≠2` 返回 400 `EC-54`（`data.fields[0].field = "X-API-Version"`）；服务端最低支持版本由 `MIN_SUPPORTED_VERSION_CODE` 控制，低于它返回 426 `EC-69`',
    "- **分页约定**：keyset 游标分页——入参 `limit`（≤50）+ `cursor`，出参 `{ items, nextCursor }`；`nextCursor:null` 表示已到末页。**游标非法时两种语义并存**：设备列表静默回退首屏（200），其余列表返回 422 `EC-55`（`data.field=cursor`）",
    "",
    "## 2. 认证（better-auth JWT 直验）",
    "",
    "- `Authorization: Bearer <better-auth JWT>`：APP 通过 CP better-auth 登录后获取（`get-session` 的 `set-auth-jwt`），服务端本地 JWKS 验签（iss/aud 校验）",
    "- `X-Device-Id`：设备标识（多设备场景随请求携带；与令牌所属设备不一致时按越权返回 403 `EC-29`）",
    "- `sub=users.id` 直查本地用户；用户不存在或账号被禁返回 403 `FORBIDDEN_BANNED`",
    "- 设备令牌：`Authorization: Bearer dst_…`（匿名登记签发；仅设备域接受，sha256 入库、吊销即时生效）",
    "- 三套身份不得混用（纲领红线）：`users.id`（App 用户与 CP 管理员共用主键）/ 设备令牌 / API Key 各自独立",
    "",
    "## 3. 限流与配额",
    "",
    "- 频控按端点独立计（见各操作 description 的「频控」段），超限返回 429 `EC-05`，`Retry-After` 秒数在响应头",
    "- **频控响应头**：设有频控的端点**成功响应也常驻** `RateLimit-Limit`（窗口额度）/ `RateLimit-Remaining`（剩余次数）/ `RateLimit-Reset`（重置时刻，Unix 秒），被拒时追加 `Retry-After`；未设频控的端点不返回该组头，客户端按缺省兼容",
    "- **额度查询**：设备配额不单设端点——`GET /api/v1/devices` 出参含 `deviceLimit`（上限）与 `quotaBreakdown`（分桶 `{ used, quota }`，`quota: null` 表示不限），配合 `RateLimit-Remaining` 即可推算剩余；其余配额随对应资源列表/详情出参返回",
    "- 配额（MVP）：设备 3 台/账号；条目按策略类型配额，超限 409 `EC-50`；诊断包默认 20 MiB / 上传 1 次每分钟",
    "",
    "## 4. 错误处理",
    "",
    "错误响应**只有一种形态**：7 字段契约信封 `{ code, messageKey, message, data, traceId, requestId, serverTime }`（schema 组件 `AppErrorEnvelope`，`code` 恒为错误目录 `EC-nn`，`data` 仅 `ErrorData` 诊断字段或 null）。端侧只按 `code` 分支、按 `messageKey` 取三语文案，不解析 `message`。所有响应均带 `X-Request-Id` 与 `X-Trace-Id`（32 位 hex，与日志/审计/错误体同源）。`message` 均已模糊化，不泄露内部细节。域错误码总表：",
    "",
    buildAppErrorTableMarkdown(),
    "",
    "## 5. 文档访问",
    "",
    "本页（/api/v1/docs）与 spec.json 仅限 CP 管理员会话访问——契约内容不出管理边界（issue #9 红线延续）。",
    "",
    "**聚合目录策略（审计 §5 #11 决定：admin-only，不登记）**：App spec 不登记进 `api-docs/sources/`。原因：①本挂载点已受 `allowDocs` 管理员守卫实时校验（role/banned/roleEnabled 取 DB 实时值），登记到 `app-v1.json` 只是同一份内容的第 4 份副本（`src/lib/openapi/generated/app-v1.json`、`docs/contracts/openapi/app-v1.json` 之外）；②该目录由 `bun run api-docs:validate` 单独校验，`ci:contracts` 不覆盖，副本必然随契约演进漂移；③聚合目录的可见范围（内网/管理员）与本页一致，未带来额外受众。若未来面向外部开发者发布，需先解决脱敏与版控，再改为登记。",
  ].join("\n");
}

/**
 * 构建 App REST spec 根字段（info/servers/tags/components.securitySchemes）。
 *
 * @returns OpenAPI base 对象（OpenAPIReferenceHandlerPlugin spec 回调专用）
 */
export function buildAppSpecBase() {
  return {
    info: {
      title: "Open Template Base App API",
      // 版本号唯一来源 version.json（经 src/lib/version.ts 读取；禁止硬编码）
      version: APP_VERSION,
      license: { name: "MIT", identifier: "MIT" },
      description: buildAppDescription(),
    },
    // 契约 path 已含 /api/v1 前缀（D-4）→ servers 不可再挂前缀；"/" 随部署 origin 自适应
    servers: [{ url: "/", description: "App REST API（契约路径自带 /api/v1 前缀）" }],
    tags: [
      {
        name: "devices",
        description:
          "设备域：匿名登记（3 次/分钟/IP）/ 登录后认领 / 令牌轮换 / 心跳 / 设备列表 / 账号通道自助动作（suspend·resume·remove 需 deviceProof，purpose=devices:manage）",
      },
      {
        name: "rule-data",
        description:
          "规则数据云同步（旧 JSONL 通道）：仅 list / download / delete 可用；PUT/DELETE 写接口已退役 → 403 `EC-45` + `data.feature=legacy_rule_writes`，新写入请用 policies/entries",
      },
      {
        name: "entries",
        description:
          "规则条目（App 端本人资源）：CRUD + validateOnly 预校验；墓碑 90 天内同三元组复活复用 entryId",
      },
      {
        name: "policies",
        description:
          "防护方案：创建 / 修改（幂等键必填）/ 详情 / 快照 / 条目增删改 / 网络策略绑定 / 应用回执（apply-report）",
      },
      {
        name: "network-policy",
        description: "网络策略快照与生效回执（upstreams 为对象数组；条件请求可 304）",
      },
      {
        name: "stats",
        description:
          "统计同意与上报：同意纪元（consentEpoch）/ 上报 / 查询 / 删桶；未同意或代次落后返回 403 `EC-67`",
      },
      {
        name: "notifications",
        description:
          "站内通知：列表（游标分页）/ 标记已读（ids 与 all 互斥，单次上限 200）；scope=group 仅主控",
      },
      {
        name: "feedback",
        description: "反馈提交（幂等 24h；诊断包引用需通道开启）",
      },
      {
        name: "diagnostics",
        description:
          "诊断包上传凭证（S3 POST policy，15 分钟有效）；通道默认关闭 → 404 `EC-89`；响应体不含任何凭据明文",
      },
    ],
    components: { securitySchemes: APP_SECURITY_SCHEMES },
  };
}
