/**
 * App REST（/api/v1）操作文案：`summary` / `description` 的真源（简体中文）。
 *
 * 对应 `docs/audit/api-docs-review-2026-11-22.md` §5 #9（`.meta({ examples })` 与文档
 * 可用性）以及 `docs/API文档撰写规范.md` 第十一章：
 * - **中文**对外表述（面向外部集成方，术语与错误码保留原文标记）；
 * - **限流口径与实现一致**（数值取自各域 limiter 常量，不写"通常/视配置而定"）；
 * - 每条 description 至少给出：鉴权通道、幂等/错误语义、限流数值；
 * - `Idempotency-Key` / `X-Client-Timestamp` 等请求头由 `app-request-headers.ts` 声明为
 *   参数，这里只做语义说明，不再重复类型。
 *
 * 表是显式登记：spec 里出现表里没有的 operation 不会被改文案（保持契约原文），
 * 而表里登记了 spec 中不存在的 operationId 时生成期直接抛错，避免文档静默失真。
 */
import type { OpenAPIDocument } from "@orpc/openapi";

import { asRecord, jsonObject } from "@/lib/json";

/** 单个操作的对外文案 */
export interface AppOperationDoc {
  /** 中文摘要（≤60 字符，展示在 API 列表） */
  readonly summary: string;
  /** 中文说明：鉴权通道、幂等/错误语义、限流数值 */
  readonly description: string;
}

/** operationId → 文案（与 `internalAppRouter` 的路径键一一对应） */
export const APP_OPERATION_DOCS: Readonly<Record<string, AppOperationDoc>> = {
  "devices.list": {
    summary: "列出绑定到调用方的设备",
    description:
      "通道由令牌前缀决定：账号会话返回该账号的全部设备，`dst_` 设备令牌只返回调用方设备并忽略 `include` 中的 `invite`/`pendingJoin` 取值。`include` 可重复（`pendingJoin`/`invite`/`consent`）；未知取值忽略，缺省或全部未知时返回全部内容（含同意状态）。结果按 `lastSeenAt` 倒序（`null` 排最后）、再按 `deviceId` 倒序；已移除设备不返回。非法 `cursor` 静默回落到第一页（不返回 410/422）。`limit` 为 1-100（默认 50）；越界或非整数应答 422 EC-55。应答携带 `Cache-Control: no-store`。限流：每账号 30 请求/分钟（子设备按设备计数）。",
  },
  "devices.register": {
    summary: "注册匿名设备",
    description:
      "公开端点（`security: []`），用于首次启动、账号尚不存在时。校验 Ed25519 `deviceProof`（`purpose=devices:register`，对 `{platform, appVersion, deviceName, publicKey}` 的规范化 JSON 签名），时钟窗口 300 秒并做 nonce 去重，随后返回 `deviceId` 与设备令牌（`dst_`，仅展示一次）。此处不做账号绑定；登录后调用 claim。公钥按 TOFU 固定：后续更换密钥必须由旧私钥签名。限流：每 IP 3 请求/分钟；被拒绝时返回 429 并带 `Retry-After`。",
  },
  "devices.claim": {
    summary: "为已登录账号认领设备",
    description:
      "把匿名设备绑定到已登录账号，并回显 `accountId`/`deviceId`，客户端无需二次查询。幂等：重复调用返回首次的 `joinedAt` 且不刷新。设备已绑定到其他账号返回 409；已移除设备与未知设备均返回 404；已暂停设备返回 403。设备令牌不迁移。无端点级限流。",
  },
  "devices.renew": {
    summary: "轮换设备令牌",
    description:
      "设备通道（`dst_`）。吊销当前令牌并签发新值；旧令牌立即返回 401，`reason=rotated`。`deviceProof` 使用 `purpose=devices:renew` 与已注册公钥，对 `{newPublicKey}` 的规范化 JSON 签名；`newPublicKey` 不同则换钥，必须由旧私钥签名，故签名缺失或非法返回 403（对应 EC-29），而普通续期上的非法签名返回 401。无端点级限流。",
  },
  "devices.heartbeat": {
    summary: "上报设备心跳",
    description:
      "设备通道；`deviceId` 取自令牌、不能由请求体指定，故跨设备调用在结构上不可能。可选的 `X-Client-Timestamp` 头（RFC 3339 UTC）只用于时钟偏差测量：有偏差始终应答 200 并返回 `clockSkewSeconds`，绝不返回 EC-36，因此不会有心跳被静默丢弃。天然的按分钟幂等：同一设备同一请求体在 1 分钟内返回缓存结果、不产生额外写入，但配额仍然计数。限流：每设备 12 请求/分钟（429 `RATE_LIMITED`，`data.code=HEARTBEAT_RATE_LIMITED`，并带 `Retry-After`）。",
  },
  "devices.consent": {
    summary: "更新统计同意开关",
    description:
      "仅设备通道：主控代成员操作或使用账号令牌返回 403 EC-29。缺少 `granted` 返回 400 EC-54；缺少 `policyVersion`/`consentVersion` 返回 422 EC-54；`deviceProof` 校验失败或 nonce 重放返回 422 EC-59；令牌 epoch 与存储 epoch 不一致返回 403 EC-67（`reason=epoch_stale`）。重复提交相同取值返回 200 且不推进 epoch。限流：每设备 10 请求/分钟（429 `RATE_LIMITED`，`data.code=STATS_CONSENT_RATE_LIMITED`）。",
  },
  "devices.deviceAction": {
    summary: "管理设备（移除/暂停/恢复/退出）",
    description:
      "通道由令牌前缀决定：`dst_` 设备令牌只允许子设备对自身 `resume` 或 `leave`；账号会话允许主控对任意成员设备 `remove`/`suspend`/`resume`，且需要 `deviceProof`（`purpose=devices:manage`，对 `DELETE /api/v1/devices/{deviceId}` 的规范化签名；缺少证明或公钥未注册返回 422 EC-55，签名错误或 nonce 重放返回 422 EC-59）。`action` 默认 `remove`：`remove` 释放席位，`suspend` 保留席位并签发 24 小时一次性 `resumeCode`，`resume` 重新校验证明与该 code。`Idempotency-Key`（UUIDv7）必填。限流：每凭据 5 请求/分钟。",
  },
  "diagnostics.uploadBundle": {
    summary: "申请诊断包上传目标",
    description:
      "仅设备通道；桌面客户端返回 401 EC-03。通道默认关闭，关闭时在读取任何请求体之前返回 404 EC-89，客户端回退到本地导出。开启时只接受脱敏元数据（`bundleSha256` 为 64 位小写十六进制、`sizeBytes` 上限 20 MiB、必填 `includesLogs`、`sensitiveScan{state,scannerVersion,findingCount}`）；诊断包本身经返回的 S3 POST 策略直传对象存储（`upload.url` 有效期 15 分钟、单对象、`content-length-range` 由存储侧强制），绝不可内联。幂等键 `deviceId+bundleSha256` 在 7 天内返回同一 `uploadId` 并重新校验已存对象。限流：每设备 1 请求/分钟。",
  },
  "entries.listEntries": {
    summary: "列出策略条目",
    description:
      "仅账号令牌。`kind` 默认全部分类（`custom` 是 `blacklist` 的别名）；`q` 按规范化取值的子串匹配（2-64 字符）。键集分页（`updatedAt` 倒序、`entryId` 倒序）；未知 `cursor` 回落到第一页。应答包含条目配额视图。限流：每账号 60 请求/分钟。",
  },
  "entries.createEntry": {
    summary: "创建策略条目",
    description:
      "账号令牌加主控角色。除 `validateOnly=true` 外 `Idempotency-Key` 必填。`pattern`/`domain` 二选一；服务端规范化取值并返回 `entryType`。黑名单接受 domain/wildcard/regex/adblock，白名单只接受 domain/wildcard。重复返回 409 EC-21（白名单为 EC-23，跨列表冲突时 `data.conflictList`）。配额在写事务内重算，超额返回 409 EC-22。限流：每账号 30 请求/分钟。",
  },
  "entries.updateEntry": {
    summary: "更新策略条目",
    description:
      "账号令牌加主控角色。`Idempotency-Key` 必填；空补丁返回 422 EC-55。来源条目返回 403 EC-29（`data.hint=COPY_AS_USER`）。带 `expectedUpdatedAt` 时按 CAS 执行，冲突返回 409 EC-82（`data.reason=entry_revision_conflict`）。修改 `pattern` 只推进 `entriesRevision`，不推进 `policyRevision`。限流：每账号 30 请求/分钟。",
  },
  "entries.deleteEntry": {
    summary: "删除策略条目",
    description:
      "账号令牌加主控角色。软删除并保留 90 天墓碑：窗口内重建同一键复用该行与 `entryId`，不再消耗配额。重复删除返回 404 EC-50；来源条目返回 403 EC-29（`data.hint=COPY_AS_USER`）；已归档策略返回 409 EC-55（`data.reason=archived`）。限流：每账号 30 请求/分钟。",
  },
  "feedback.submitFeedback": {
    summary: "提交产品反馈",
    description:
      "接受 app JWT 或设备令牌。`clientFeedbackId`（客户端生成的 UUIDv7）是 24 小时窗口的幂等键：重放返回同一 `feedbackId` 且 `replayed=true`。正文 1-1000 字符。`includeDiagnostics` 必填；诊断通道关闭时必须为 `false`（否则 400 EC-54）；为 `true` 时 `diagnosticBundleId` 必填且必须属于本设备。限流：每设备 3 请求/分钟、10 请求/天（429 EC-05 / EC-62）。",
  },
  "network.getNetworkPolicy": {
    summary: "读取网络策略对象",
    description:
      "账号 `master`/`member` 或本策略的设备令牌可读；子设备获得 `readOnly=true` 与 `capabilities.apply=false`。历史账号惰性创建：无记录时返回默认值且不落库。应答携带 `Cache-Control: private, no-store`。无端点级限流。",
  },
  "network.putNetworkPolicy": {
    summary: "替换网络策略对象",
    description:
      "账号令牌加 `master` 角色；`member` 与子设备返回 403 EC-29。`Idempotency-Key`（UUIDv7）必填。`expectedRevision` 必须等于服务端 `policyRevision`，否则 409 EC-82。请求体中的只读字段返回 422 EC-64（`data.readOnlyFields`）。`resolutionMode=system` 时非法 upstream 原样存储；无 upstream 却切到 `encrypted` 返回 422 EC-64（`data.field=upstreams`）。只有真实变更才推进 `policyRevision`；内容未变的重复写入不推进。限流：每账号 10 请求/分钟。",
  },
  "notifications.listNotifications": {
    summary: "列出通知与未读数",
    description:
      "双通道（设备令牌或 app JWT）。`scope=self`（默认）返回账号级通知加本设备通知；`scope=group` 返回整个账号，仅主控可用（子设备返回 403 EC-29）。每页固定 50 条，不透明游标必须属于当前账号与 scope（否则 422 EC-55）。通知保留 30 天，过期后不可见；正文只带消息键，绝不包含域名或命中详情。限流：每凭据 30 请求/分钟。",
  },
  "notifications.markRead": {
    summary: "标记通知已读或未读",
    description:
      "双通道。`ids`/`all` 二选一（同时给出或都缺失返回 422 EC-55）；`ids` 为 1-200 条且每个 id 必须对调用方可见（否则 403 EC-29）；`all=true` 只影响 `self` scope。缺少 `read` 标记返回 400 EC-54。按 id 天然幂等：重复标记返回 200 且 `updatedCount=0`。限流：每凭据 30 请求/分钟。",
  },
  "policies.createPolicy": {
    summary: "创建防护策略",
    description:
      "账号令牌加主控角色。`Idempotency-Key`（UUIDv7）必填，按 account+endpoint+key 作用 24 小时，故重放返回同一 `policyId`，而同一键不同请求体返回 409 EC-98。MVP 每账号只允许一个未归档策略；第二个返回 403 EC-72（`data.maxPolicies=1`）。`quota.rule.limit` 取自冻结的套餐常量（权益体系落地前为免费版），`quota.rule.used` 统计自建条目。限流：每账号 3 请求/分钟。",
  },
  "policies.renamePolicy": {
    summary: "重命名防护策略",
    description:
      "账号令牌加主控角色。`name` 为 1-30 字符（去空白，拒绝控制字符）。重命名属于策略对象变更，`policyRevision` 加一。带 `expectedRevision` 时按 CAS 执行，冲突返回 409 EC-82（`data.reason=policy_revision_conflict`）；已归档策略返回 409 EC-55（`data.reason=archived`）。`Idempotency-Key` 必填；重放返回首次结果且 `replayed=true`，不再自增。限流：每账号 5 请求/分钟。",
  },
  "policies.getPolicySnapshot": {
    summary: "读取策略快照",
    description:
      "仅设备令牌；账号令牌无法获取。应答包含网络策略、高级设置与来源引用，绝不包含规则正文或签名材料。`ETag` 为弱校验器：`If-None-Match` 匹配时返回 304 且空正文，`policyRevision` 不变（查询参数 `ifNoneMatch` 是已废弃别名，请求头优先）。跨集合或非法的 `selection[]` 引用返回 403 EC-29 且不泄露存在性。限流：每设备 60 请求/分钟。",
  },
  "policies.reportPolicyApply": {
    summary: "上报策略应用结果",
    description:
      "仅设备令牌。记录客户端侧结果（applied、rejected、failed、rolled_back）；绝不触发服务端回滚，也不改变策略对象或 `policyRevision`。拒绝规则内容、堆栈与域名；`errorCode` 接受本 API 的 EC 码或客户端本地码。`policyRevision`/`etag` 不匹配返回 409 EC-82（`data.reason=policy_revision_conflict`）；rejected/failed/rolled_back 缺少 `errorCode` 返回 400 EC-54；`appliedAt` 超前超过 5 分钟返回 422 EC-36；同一设备同一版本的重复上报返回 200 且 `replayed=true`。限流：每设备 6 请求/分钟。",
  },
  "ruleData.list": {
    summary: "列出规则包",
    description:
      "列出调用方自己的规则包，使用键集游标（`updatedAt` 倒序、再 `id` 倒序），并返回配额视图（`used`/`max`）；游标取自上一次的 `nextCursor`。`limit` 为 1-50（默认 20）。限流：每账号 100 请求/分钟。",
  },
  "ruleData.upload": {
    summary: "上传规则包（JSONL）",
    description:
      "仅限调用方的 `multipart/form-data` JSONL 上传。校验在任何写入之前完成：UTF-8 且无 BOM、最大 5 MB、最多 10000 行、每行最多 64 KB。重名返回 422（覆盖须用 PUT），配额超额返回 422（在行锁下判定）；插入失败时通过删除已写入对象补偿。限流：每账号 6 请求/分钟。",
  },
  "ruleData.downloadUrl": {
    summary: "创建规则包下载 URL",
    description:
      "为调用方自己的规则包返回预签名下载 URL（TTL 300 秒，私有 COS 读）。他人 id 与不存在的 id 均返回 404，绝不泄露存在性；签名 URL 内含临时凭据，不得写入日志。限流：每账号 100 请求/分钟。",
  },
  "ruleData.overwrite": {
    summary: "覆盖规则包",
    description:
      "以 `multipart/form-data` 替换调用方自己的规则包。在 `FOR UPDATE` 下执行；sha256 保证幂等（内容未变不产生新版本），真实变更则推进 `version` 并立即删除旧对象（不保留历史）。新载荷遵循上传校验规则。限流：每账号 6 请求/分钟。",
  },
  "ruleData.remove": {
    summary: "删除规则包",
    description:
      "删除调用方自己规则包的存储对象与表行；他人 id 与不存在的 id 均返回 404。对象删除失败时保留行以便重试，调用返回 503 `STORAGE_UNAVAILABLE`。成功返回 `204` 与空正文。限流：每账号 6 请求/分钟。",
  },
  "stats.logUplink": {
    summary: "读取日志上行边界声明",
    description:
      "设备通道（`dst_` 令牌，含未认领的匿名设备）。返回当前生效的上传白名单（13 个字段）、禁止字段（14 个）、四档原始日志保留级别、3 的匿名阈值以及五项上传限制——这是客户端唯一可引用的合规声明。`rawLogUplink` 恒为 `false`，`aggregateUplink` 恒为 `true`；该调用只读，绝不改变同意状态。只读取 `locale` 查询参数（其他参数忽略，默认 zh-CN）。限流：每设备 60 请求/分钟（429 `RATE_LIMITED`，`data.code=LOG_UPLINK_RATE_LIMITED`）。",
  },
  "stats.uploadAggregate": {
    summary: "上传聚合统计",
    description:
      "设备通道且同意 epoch 匹配：令牌 `consentEpoch` 必须等于 `stats_consents` 当前 epoch 且状态为 `granted`，否则 403 EC-67（`data.consentedDeviceCount` 与 `data.reason`）。载荷为单周期闭合聚合（13 字段白名单、五段 `dimensions`）：多一个字段整包返回 422 EC-68，缺少必填字段返回 400 EC-54，5 分钟周期未对齐、跨天、跨度超 24 小时或范围超 30 天返回 422 EC-77，请求体超 2 MiB 返回 413 EC-76（`bytes`/`maxBytes`/`domainCount`/`ipCount`）。幂等键 `deviceId+periodStart+periodEnd` 作用 24 小时：相同请求体替换该批次且 `duplicates=1`，不同请求体返回 409 EC-98。限流：每设备 12 请求/分钟。",
  },
  "stats.queryAggregate": {
    summary: "查询聚合统计",
    description:
      "返回 `[periodStart, periodEnd)` 内按 `dimension` 切分的桶（`limit` 上限 50，无游标）。接受设备令牌（仅自身范围）或 app JWT（须通过 `scope`）；结果聚合且做 k-匿名。限流：每凭据 30 请求/分钟。",
  },
  "stats.purgeAggregate": {
    summary: "清除聚合统计",
    description:
      "删除调用方自身在给定窗口内的聚合桶；接受设备令牌或 app JWT，绝不触碰其他账号数据。限流：每凭据 3 请求/分钟。",
  },
};

/** HTTP method 名（`paths.*` 下的操作键），用于过滤 `parameters`/`servers` 等兄弟字段 */
const HTTP_METHODS: Readonly<Record<string, true>> = {
  get: true,
  post: true,
  put: true,
  patch: true,
  delete: true,
};

/**
 * 覆盖单个 operation 的文案。
 *
 * @param raw - 操作对象（任意形态）
 */
function applyDoc(raw: unknown): void {
  if (!raw || typeof raw !== "object") return;
  const operation = asRecord(raw);
  const operationId = operation.operationId;
  if (typeof operationId !== "string") return;
  const text = APP_OPERATION_DOCS[operationId];
  if (!text) return;
  operation.summary = text.summary;
  operation.description = text.description;
}

/**
 * 用 `APP_OPERATION_DOCS` 覆盖每个 operation 的 `summary` / `description`（原地修改，幂等）。
 *
 * 覆盖关系（表 ↔ spec operationId 是否一一对应）由 `app-spec-contract.test.ts`
 * 对生成产物断言，生成期不抛错，避免片段化路由替身无法生成文档。
 *
 * @param spec - `generateAppSpec()` 产出的文档
 */
export function applyAppOperationDocs(spec: OpenAPIDocument<"3.2.0">): void {
  const doc = asRecord(spec);
  const paths = jsonObject(doc.paths) ?? {};
  for (const pathItem of Object.values(paths)) {
    const operations = jsonObject(pathItem);
    if (!operations) continue;
    for (const [method, raw] of Object.entries(operations)) {
      if (HTTP_METHODS[method] === true) applyDoc(raw);
    }
  }
}
