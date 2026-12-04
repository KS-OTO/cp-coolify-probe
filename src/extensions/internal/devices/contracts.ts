/**
 * 设备域 App REST 契约（P1-04：匿名登记 / claim / 令牌轮换）。
 *
 * 依据：C-39/C-40（`docs/audit/review-pm.md:80-91`）、C-13/C-15/C-16
 * （`docs/requirements/app-v2-api-integration-plan.md`）、`tasks/plan.md` P1-04。
 * 路径自带 `/api/v1` 前缀（D-4），与 rule-data 域同口径。
 */
import { oc } from "@orpc/contract";

import "@orpc/openapi/extensions/route";
import { z } from "zod";

import { SECURITY_APP_JWT, SECURITY_DEVICE_TOKEN } from "../rule-data/openapi-base";

/**
 * 设备域对外错误码（`EC-nn` 冻结真源，见 `docs/contracts/errors/errors.yaml`）。
 *
 * C-02 禁令：App 面不新造 UPPER_SNAKE 码（门禁 `contract:orpc-codes`），
 * 因此这里直接复用目录条目：`EC-04` 401 / `EC-29` 403 / `EC-30` 404 /
 * `EC-86` 409（C-39 裁定的 claim 冲突）/ `EC-98` 409（proof 重放）/
 * `EC-54` 400（契约头缺失，如心跳缺 `X-Client-Timestamp`）/
 * `EC-55` 422（字段校验，替代 App 面默认的 `BAD_REQUEST` 400）/
 * `EC-59` 422（`deviceProof` 验签失败，API-75 V-75-04）/ `EC-67` 403（同意纪元落后，V-75-06）/
 * `EC-99` 409（并发写或政策版本非当前，V-75-03/V-75-07）。
 * `RATE_LIMITED` 为仓内既有 429 约定（目录暂无通用频控条目，补齐后替换）。
 */
export const DEVICE_ERROR_CODES = {
  notAuthenticated: "EC-03",
  unauthorized: "EC-04",
  forbidden: "EC-29",
  removeSelfForbidden: "EC-31",
  notFound: "EC-30",
  malformed: "EC-54",
  invalid: "EC-55",
  conflict: "EC-86",
  replay: "EC-98",
  proofInvalid: "EC-59",
  consentRequired: "EC-67",
  unresolved: "EC-99",
  /** `#64` 一码一状态：自救码过期单列 410，不再与「值非法」共用 422 */
  resumeCodeExpired: "EC-903",
  rateLimited: "RATE_LIMITED",
} as const;
/** 域错误码（oRPC 错误码 → 对外消息） */
export const deviceErrors = {
  [DEVICE_ERROR_CODES.unauthorized]: {
    message: "未登录、凭证无效，或 deviceProof 验签/时间窗失败",
  },
  [DEVICE_ERROR_CODES.notAuthenticated]: { message: "未携带任何有效凭证" },
  [DEVICE_ERROR_CODES.removeSelfForbidden]: { message: "主控不能移除自己，请改用删除账号" },
  [DEVICE_ERROR_CODES.forbidden]: { message: "设备状态或密钥不匹配，禁止该操作" },
  [DEVICE_ERROR_CODES.notFound]: { message: "设备不存在（已移除与不存在同响应）" },
  [DEVICE_ERROR_CODES.malformed]: { message: "缺少契约要求的请求头或参数" },
  [DEVICE_ERROR_CODES.invalid]: { message: "字段校验失败" },
  [DEVICE_ERROR_CODES.conflict]: { message: "设备已被其他账号绑定" },
  [DEVICE_ERROR_CODES.proofInvalid]: { message: "deviceProof 验签失败或 nonce 已使用" },
  [DEVICE_ERROR_CODES.consentRequired]: { message: "同意纪元落后，需刷新令牌后重试" },
  [DEVICE_ERROR_CODES.unresolved]: { message: "并发写入或版本落后，请重新拉取后重试" },
  [DEVICE_ERROR_CODES.replay]: { message: "deviceProof 重放" },
  [DEVICE_ERROR_CODES.resumeCodeExpired]: {
    message: "自救码已过期，请让主控重新暂停该设备以获取新码",
  },
  [DEVICE_ERROR_CODES.rateLimited]: { message: "触发限流" },
} as const;

/**
 * 域错误码 → HTTP 状态（挂载点与 spec 生成器合并进 `errorStatusMap`）。
 *
 * 每一项都显式声明：oRPC 对未登记的码回落 500，不允许依赖隐式默认。
 */
export const DEVICE_ERROR_STATUS_MAP = {
  [DEVICE_ERROR_CODES.notAuthenticated]: 401,
  [DEVICE_ERROR_CODES.removeSelfForbidden]: 403,
  [DEVICE_ERROR_CODES.unauthorized]: 401,
  [DEVICE_ERROR_CODES.forbidden]: 403,
  [DEVICE_ERROR_CODES.notFound]: 404,
  [DEVICE_ERROR_CODES.malformed]: 400,
  [DEVICE_ERROR_CODES.invalid]: 422,
  [DEVICE_ERROR_CODES.conflict]: 409,
  [DEVICE_ERROR_CODES.proofInvalid]: 422,
  [DEVICE_ERROR_CODES.consentRequired]: 403,
  [DEVICE_ERROR_CODES.unresolved]: 409,
  [DEVICE_ERROR_CODES.replay]: 409,
  [DEVICE_ERROR_CODES.resumeCodeExpired]: 410,
  [DEVICE_ERROR_CODES.rateLimited]: 429,
} as const;

/** 设备证明（`CP-DEVPROOF-v1` 规范串，C-13） */
const deviceProofSchema = z.strictObject({
  /** 一次性随机值（≥128 bit 建议；进程内 10 分钟去重） */
  nonce: z.string().min(16).max(64),
  /** Unix 秒或 RFC3339；与服务端偏差 ≤300s */
  timestamp: z.string().min(1).max(40),
  /** Ed25519 签名（base64） */
  signature: z.string().min(16).max(512),
});

/** 公开端点（`security: []`；无 x-auth/x-permission） */
function publicSpec<T extends object>(
  current: T,
): T & { security: ReadonlyArray<Record<string, string[]>> } {
  return { ...current, security: [] };
}

/** 账号通道（better-auth JWT） */
function appJwtSpec<T extends object>(
  current: T,
): T & { security: ReadonlyArray<Record<string, string[]>> } {
  return { ...current, security: [{ [SECURITY_APP_JWT]: [] }] };
}

/** 设备通道（不透明设备令牌） */
function deviceTokenSpec<T extends object>(
  current: T,
): T & { security: ReadonlyArray<Record<string, string[]>> } {
  return { ...current, security: [{ [SECURITY_DEVICE_TOKEN]: [] }] };
}

/** 双通道（设备令牌或 better-auth JWT，任一即可，由令牌前缀确定性分派） */
function eitherSpec<T extends object>(
  current: T,
): T & { security: ReadonlyArray<Record<string, string[]>> } {
  return {
    ...current,
    security: [{ [SECURITY_DEVICE_TOKEN]: [] }, { [SECURITY_APP_JWT]: [] }],
  };
}

/**
 * 设备行（APP `02_设备与邀请.md` §1.7）。
 *
 * `role`/`status`/`platform` 保持宽松字符串：端侧约定「未知值按 unknown 展示、不崩溃」
 * （§1.10），服务端不因库内新枚举值把整页变成 500。
 */
const deviceListItemSchema = z.object({
  /** 对外不透明设备 ID（`dev_` 前缀，非库内主键） */
  deviceId: z.string(),
  /** 端侧可读设备名 */
  name: z.string(),
  /** `master` / `member` */
  role: z.string().describe("master 或 member；端侧遇未知值按 unknown 展示"),
  /** `active` / `suspended`（列表不含 removed） */
  status: z.string().describe("active 或 suspended；端侧遇未知值按 unknown 展示"),
  /** `android` / `ios` / `ohos` / `windows` / `macos` / `linux` */
  platform: z.string(),
  /** 最近上报的 APP 版本 */
  appVersion: z.string().nullable(),
  /** 设备型号（旧客户端未上报为 null） */
  deviceModel: z.string().nullable(),
  /** 设备类型（旧客户端未上报为 null） */
  deviceType: z.enum(["phone", "tablet", "tv", "desktop", "other"]).nullable(),
  /** 最近活跃时刻（ISO 8601；从未上报为 null） */
  lastSeenAt: z.string().nullable(),
  /** 端侧能力集（P2 端侧能力上报落库前恒为空数组） */
  capabilities: z.array(z.string()),
  /** 统计同意状态（`include` 未含 consent 时为 unset） */
  statsConsentState: z.enum(["granted", "revoked", "unset"]),
  /** 建立设备—账号关联时刻（无 active 关联为 null） */
  joinedAt: z.string().nullable(),
});

/** 待加入条目（邀请域未上线：恒空数组，形状先冻结） */
const pendingJoinItemSchema = z.object({
  pendingJoinId: z.string(),
  name: z.string(),
  expiresAt: z.string(),
});

/** 当前邀请摘要（不下发码明文，AP-30；邀请域未上线时恒 null） */
const inviteSummarySchema = z.object({
  inviteId: z.string(),
  /** 邀请码后四位（明文仅收录入端本地） */
  codeLast4: z.string(),
  expiresAt: z.string(),
  state: z.enum(["active", "used", "expired", "revoked", "locked"]),
  remainingSlots: z.number().int().nonnegative(),
});

/** 额度桶（`quota: null` = 不限量，不是「未知」） */
const quotaBucketSchema = z.object({
  used: z.number().int().nonnegative(),
  quota: z.number().int().nonnegative().nullable(),
});

/** 设备清单响应（`GET /api/v1/devices`） */
export const deviceListOutputSchema = z.object({
  devices: z.array(deviceListItemSchema),
  pendingJoin: z.array(pendingJoinItemSchema),
  invite: inviteSummarySchema.nullable(),
  /** 当前档位设备上限（MVP 免费档 3） */
  deviceLimit: z.number().int().nonnegative(),
  /** 已同意且 active 的设备数（suspended 不计） */
  consentedDeviceCount: z.number().int().nonnegative(),
  quotaBreakdown: z.object({
    blacklist: quotaBucketSchema,
    whitelist: quotaBucketSchema,
    community: quotaBucketSchema,
    official: quotaBucketSchema,
    total: quotaBucketSchema,
  }),
  /**
   * 下一页游标；末页 `null`。
   *
   * API-60 §1.7 字段表未列出，但 §1.5 的 cursor 分页与 `00_API需求总则.md` §143
   * （列表响应 `nextCursor`）要求回传，否则端侧无法续页。
   */
  nextCursor: z.string().nullable(),
});

/** 设备清单响应类型（procedure 与测试共用） */
export type DeviceListResponse = z.infer<typeof deviceListOutputSchema>;

/** 设备域契约 */
export const devicesContract = {
  list: oc
    .route({
      method: "GET",
      path: "/api/v1/devices",
      successStatus: 200,
      summary: "设备清单与邀请摘要（APP API-60）",
      description:
        "双通道（令牌前缀确定性分派）：账号会话/API key → 本账号全量设备；`dst_` 设备令牌 → 仅本机 1 行，并忽略 include 中的 invite/pendingJoin（不报错）。include 可重复（pendingJoin/invite/consent），未知值忽略，全部未知或未传 → 全含且含 consent；未请求 consent 时行内 statsConsentState 回退 unset。cursor 为不透明串，非法游标静默回退首屏（不返 410/422）。limit 1~100 默认 50，越界或非整数 → 422 EC-55。排序 lastSeenAt 倒序、null 末尾、deviceId 倒序兜底；removed 设备不进列表。频控 30 次/分钟/账号（子设备按设备维度独立计数，429 RATE_LIMITED，data.code=DEVICE_LIST_RATE_LIMITED）。Cache-Control: no-store，无 ETag。MVP 权益/邀请域未上线：deviceLimit=3、quotaBreakdown 取免费档常量、invite=null、pendingJoin=[]；consentedDeviceCount 与 statsConsentState 走真库 stats_consents。",
      tags: ["devices"],
      spec: eitherSpec,
      queryStyles: { include: "array" },
    })
    .input(
      z.object({
        /** 可重复的包含项；未知值忽略 */
        include: z.array(z.string().min(1).max(32)).max(16).optional(),
        /** 不透明游标（非法回退首屏） */
        cursor: z.string().min(1).max(512).optional(),
        /** 1~100，默认 50；校验在 handler（422 EC-55） */
        limit: z.union([z.string().max(8), z.number()]).optional(),
      }),
    )
    .output(deviceListOutputSchema)
    .errors(deviceErrors),

  register: oc
    .route({
      method: "POST",
      path: "/api/v1/devices/register",
      successStatus: 201,
      summary: "匿名设备登记（C-39）",
      description:
        "首启无账号时登记设备：公开端点（security: []），IP 频控 3 次/分钟，deviceProof（Ed25519，purpose=devices:register，body 为 {platform,appVersion,deviceName,publicKey} 的稳定 JSON）验签 + ±300s 时间窗 + nonce 去重。返回 deviceId 与只出现一次的设备令牌（dst_）；不建账号关联，登录后另调 claim。公钥按 TOFU 登记，后续换钥须凭旧私钥签名。",
      tags: ["devices"],
      spec: publicSpec,
    })
    .input(
      z.strictObject({
        platform: z.enum(["android", "ios", "ohos", "windows", "macos", "linux"]),
        appVersion: z.string().min(1).max(32).optional(),
        deviceModel: z.string().trim().min(1).max(100).optional(),
        deviceType: z.enum(["phone", "tablet", "tv", "desktop", "other"]).optional(),
        deviceName: z.string().min(1).max(32).optional(),
        publicKey: z.string().min(16).max(4096),
        deviceProof: deviceProofSchema,
      }),
    )
    .output(
      z.object({
        deviceId: z.string(),
        deviceToken: z.object({ value: z.string(), expiresAt: z.string() }),
        registeredAt: z.string(),
      }),
    )
    .errors(deviceErrors),

  claim: oc
    .route({
      method: "POST",
      path: "/api/v1/devices/self/claim",
      successStatus: 200,
      summary: "登录后认领匿名设备（C-39）",
      description:
        "账号通道（better-auth JWT）把匿名设备绑定到本地 accountId：幂等（同账号重复 claim 返回首次 joinedAt，不刷新时间）；设备已被其他账号绑定 → 409；已移除与不存在同 404；暂停 → 403。设备令牌不迁移（令牌主体仍是设备）。",
      tags: ["devices"],
      spec: appJwtSpec,
    })
    .input(z.strictObject({ deviceId: z.string().min(4).max(64) }))
    .output(
      z.object({
        /**
         * 本地账号 ID（`users.id` → `users.id` 映射结果）。
         *
         * claim 是 App 面唯一直接回传它的端点：`GET /devices` 只给设备行，
         * 端侧拿不到账号维度标识，绑定后的第一跳因此需要它（D-12）。
         */
        accountId: z.string().describe("本次绑定到的本地账号 ID（`users.id` 的本地映射）"),
        /** 已绑定设备 ID（回显入参，便于一次响应内建立 accountId ↔ deviceId 关联） */
        deviceId: z.string().describe("已绑定设备 ID（回显请求入参）"),
        /** 首次绑定时间；幂等重复 claim 不刷新 */
        joinedAt: z.string().describe("首次绑定时间（ISO-8601；幂等重复调用不刷新）"),
        /** 本次是否把暂停态关联复活为 active */
        reactivated: z.boolean().describe("本次是否复活了历史关联"),
      }),
    )
    .errors(deviceErrors),

  renew: oc
    .route({
      method: "POST",
      path: "/api/v1/devices/{deviceId}/token:renew",
      successStatus: 200,
      summary: "设备令牌轮换（C-40）",
      description:
        "设备通道（Bearer dst_ 令牌）：吊销旧令牌并签发新值（旧值立即 401，reason=rotated）。deviceProof 的 purpose=devices:renew，以登记公钥验签，body 为 {newPublicKey} 的稳定 JSON；newPublicKey 与登记值不同即换钥，必须凭旧私钥签名——签名缺失或无效 → 403（EC-29 对位）；普通续期签名无效 → 401。",
      tags: ["devices"],
      spec: deviceTokenSpec,
    })
    .input(
      z.strictObject({
        deviceId: z.string().min(4).max(64),
        newPublicKey: z.string().min(16).max(4096).optional(),
        deviceProof: deviceProofSchema.optional(),
      }),
    )
    .output(
      z.object({
        deviceToken: z.object({ value: z.string(), expiresAt: z.string() }),
        rotated: z.boolean(),
      }),
    )
    .errors(deviceErrors),

  heartbeat: oc
    .route({
      method: "POST",
      path: "/api/v1/devices/self/heartbeat",
      successStatus: 200,
      summary: "设备心跳与配置回执（C-21/C-41）",
      description:
        "设备通道（Bearer dst_ 令牌）；deviceId 取自令牌，不接受请求体指定，因此跨设备调用在结构上不可能。请求头 X-Client-Timestamp（RFC 3339 UTC）用于偏差判定，但偏差**一律回 200 + clockSkewSeconds**（APP 02 册 §3.10 裁定，不返回 EC-36，避免静默丢弃）。限流 12 次/分钟/设备（超限 429 `RATE_LIMITED`，`data.code=HEARTBEAT_RATE_LIMITED` + `Retry-After`）。分钟自然幂等：同设备同分钟内同 body 返回缓存结果、不额外写库（仍计限流额度）。last_heartbeat_at 每次写，last_seen_at 按 24h 粒度写。pendingPolicy 在策略域（P2）落地前恒为 null。",
      tags: ["devices"],
      spec: deviceTokenSpec,
    })
    .input(
      z.strictObject({
        appVersion: z.string().min(1).max(32),
        deviceModel: z.string().trim().min(1).max(100).optional(),
        deviceType: z.enum(["phone", "tablet", "tv", "desktop", "other"]).optional(),
        platform: z.enum(["android", "ios", "ohos", "windows", "macos", "linux"]),
        capabilities: z.array(z.string().min(1).max(64)).max(32),
        protectionState: z.enum(["off", "starting", "on", "degraded", "error"]),
        resolutionMode: z.enum(["system", "encrypted"]),
        networkType: z.enum(["wifi", "cellular", "ethernet", "other"]).optional(),
        policyRevision: z.number().int().nonnegative().optional(),
        statsConsentEpoch: z.number().int().nonnegative().optional(),
      }),
    )
    .output(
      z.object({
        serverTime: z.string(),
        minSupportedVersionCode: z.number().int().nonnegative(),
        featureFlags: z.record(z.string(), z.boolean()),
        pendingPolicy: z
          .object({ policyRevision: z.number().int().nonnegative(), etag: z.string() })
          .nullable(),
        clockSkewSeconds: z.number().int(),
      }),
    )
    .errors(deviceErrors),

  consent: oc
    .route({
      method: "PUT",
      path: "/api/v1/stats/consent",
      successStatus: 200,
      summary: "写入统计同意（API-75，C-32/C-44）",
      description:
        "设备通道（Bearer dst_ 令牌）：只能由设备自身写入，主控代成员或账号令牌写入 403 EC-29。body 缺 granted → 400 EC-54；缺 policyVersion/consentVersion → 422 EC-54；deviceProof 验签失败或 nonce 重放 → 422 EC-59；令牌纪元与记录纪元不等 → 403 EC-67（reason=epoch_stale）；同值重复提交 200 且纪元不变（V-75-09）。限流 10 次/分钟/设备（429 RATE_LIMITED，data.code=STATS_CONSENT_RATE_LIMITED）。撤回触发删除链（P3 统计域落地后接入），当前仅落同意状态与纪元。",
      tags: ["stats"],
      spec: deviceTokenSpec,
    })
    .input(
      z.strictObject({
        /** 目标状态：true 授予、false 撤回 */
        granted: z.boolean(),
        /** 端侧展示的统计政策版本 */
        policyVersion: z.string().min(1).max(32),
        /** 端侧展示的同意文本版本 */
        consentVersion: z.string().min(1).max(32),
        /** CP 7 行 canonical 签名（`#63` 裁定前沿用） */
        deviceProof: deviceProofSchema,
      }),
    )
    .output(
      z.object({
        consentId: z.string(),
        state: z.enum(["granted", "revoked"]),
        consentEpoch: z.number().int().nonnegative(),
        consentedAt: z.string(),
        revokedAt: z.string().nullable(),
      }),
    )
    .errors(deviceErrors),

  deviceAction: oc
    .route({
      method: "DELETE",
      path: "/api/v1/devices/{deviceId}",
      successStatus: 200,
      summary: "移除 / 暂停 / 恢复 / 子设备退出（APP API-61）",
      description:
        "双通道（令牌前缀确定性分派）：`dst_` 设备令牌 → 子设备仅可对自己 `resume`/`leave`；其余 Bearer → 账号通道（better-auth JWT）主控可对任意成员设备 `remove`/`suspend`/`resume`，且必须携带 `deviceProof`（purpose=`devices:manage`，由调用者主控设备私钥对 `DELETE /api/v1/devices/{deviceId}` 的 canonical 签名；缺失/公钥未登记 422 EC-55，验签失败或 nonce 重放 422 EC-59）。`action` 缺省 `remove`；`remove` 释放额度、`suspend` 保留席位并下发一次性 `resumeCode`（24h）、`resume` 复核 proof+自救码后新签令牌。主控 `remove` 自己 403 EC-31、主控 `leave` 403 EC-29；跨账号/不存在/已过墓碑一律 404 EC-30（越权与不存在同响应）。`Idempotency-Key` 必填（UUIDv7，缺失/非法 422 EC-55），同键同体重放返回首次结果且 `replayed=true`（不二次签发令牌、不二次释放额度），同键异体 409 EC-98。频控 5 次/分钟/主体（429 RATE_LIMITED）。",
      tags: ["devices"],
      spec: eitherSpec,
    })
    .input(
      z.strictObject({
        /** 目标设备（`remove` 时不得为调用者自身） */
        deviceId: z.string().regex(/^dev_[0-9A-Za-z]{4,32}$/),
        /** 动作；缺省 `remove` */
        action: z.enum(["remove", "suspend", "resume", "leave"]).optional(),
        /** 是否释放额度（仅 `remove`/`leave` 生效，默认 true） */
        releaseSlot: z.boolean().optional(),
        /** 账号通道 `remove`/`suspend`/`resume` 必填（purpose `devices:manage`）；无账号令牌时 `resume` 也必填 */
        deviceProof: deviceProofSchema.optional(),
        /** 无账号令牌时 `resume` 必填（`suspend` 下发的一次性码） */
        resumeCode: z.string().min(4).max(64).optional(),
      }),
    )
    .output(
      z.object({
        /** 操作后状态 */
        status: z.enum(["active", "suspended", "removed"]),
        /** 是否为删除语义（`remove`/`leave`） */
        removed: z.boolean(),
        /** 会话吊销时刻；`resume` 为 null */
        sessionRevokedAt: z.string().nullable(),
        /** 仅 `suspend` 返回，只出现一次 */
        resumeCode: z.string().nullable(),
        /** 仅 `resume` 返回，只出现一次 */
        deviceToken: z.object({ value: z.string(), expiresAt: z.string() }).nullable(),
        /** 是否释放额度 */
        releasedSlot: z.boolean(),
        /** 是否命中幂等重放 */
        replayed: z.boolean(),
        /** 生效时刻（设备下次心跳即失效） */
        effectiveAt: z.string(),
      }),
    )
    .errors(deviceErrors),
};
