/**
 * 网络策略 App REST 契约（P2-04：读 / 写）。
 *
 * 依据：APP `03_防护方案与策略对象.md:602-663`（API-49）与
 * `08_接口_契约_错误码.md:76-91`（能力位）。路径自带 `/api/v1` 前缀。
 *
 * 读 = 双通道（账号 master/member + 本集设备令牌）；写 = 仅账号 master。
 */
import { oc } from "@orpc/contract";

import "@orpc/openapi/extensions/route";
import { z } from "zod";

import {
  CAPABILITY_UNION,
  NETWORK_POLICY_LIMITS,
  networkPolicyPutSchema,
} from "@/lib/contract/network-policy";

import { SECURITY_APP_JWT, SECURITY_DEVICE_TOKEN } from "../rule-data/openapi-base";

/**
 * 网络策略域错误码（复用冻结目录）。
 *
 * `EC-03` 401 / `EC-29` 403（member、子设备写入、跨账号）/
 * `EC-55` 422（缺幂等键、归档集写入）/ `EC-64` 422（字段非法、能力缺失、加密无上游）/
 * `EC-66` 422（URL 含凭据或协议不安全）/ `EC-69` 426（强更期）/ `EC-82` 409（版本冲突）/
 * `EC-98` 409（同键不同体）/ `RATE_LIMITED` 429。
 */
export const NETWORK_ERROR_CODES = {
  notAuthenticated: "EC-03",
  forbidden: "EC-29",
  invalid: "EC-55",
  fieldInvalid: "EC-64",
  unsafeUrl: "EC-66",
  upgradeRequired: "EC-69",
  revisionConflict: "EC-82",
  replay: "EC-98",
  rateLimited: "RATE_LIMITED",
} as const;

/** 域错误码 → 对外消息 */
export const networkErrors = {
  [NETWORK_ERROR_CODES.notAuthenticated]: { message: "未携带任何有效凭证" },
  [NETWORK_ERROR_CODES.forbidden]: { message: "无权限或方案不属于当前账号" },
  [NETWORK_ERROR_CODES.invalid]: { message: "字段校验失败" },
  [NETWORK_ERROR_CODES.fieldInvalid]: { message: "网络策略字段不合法" },
  [NETWORK_ERROR_CODES.unsafeUrl]: { message: "上游地址不安全" },
  [NETWORK_ERROR_CODES.upgradeRequired]: { message: "客户端版本过低，请升级后重试" },
  [NETWORK_ERROR_CODES.revisionConflict]: { message: "方案已被修改，请刷新后重试" },
  [NETWORK_ERROR_CODES.replay]: { message: "同键不同体，请更换 Idempotency-Key" },
  [NETWORK_ERROR_CODES.rateLimited]: { message: "触发限流" },
} as const;

/** 域错误码 → HTTP 状态（挂载点与 spec 生成器合并进 `errorStatusMap`） */
export const NETWORK_ERROR_STATUS_MAP = {
  [NETWORK_ERROR_CODES.notAuthenticated]: 401,
  [NETWORK_ERROR_CODES.forbidden]: 403,
  [NETWORK_ERROR_CODES.invalid]: 422,
  [NETWORK_ERROR_CODES.fieldInvalid]: 422,
  [NETWORK_ERROR_CODES.unsafeUrl]: 422,
  [NETWORK_ERROR_CODES.upgradeRequired]: 426,
  [NETWORK_ERROR_CODES.revisionConflict]: 409,
  [NETWORK_ERROR_CODES.replay]: 409,
  [NETWORK_ERROR_CODES.rateLimited]: 429,
} as const;

/** 账号通道 */
function appJwtSpec<T extends object>(
  current: T,
): T & { security: ReadonlyArray<Record<string, string[]>> } {
  return { ...current, security: [{ [SECURITY_APP_JWT]: [] }] };
}

/** 双通道（设备令牌或账号令牌） */
function eitherAuthSpec<T extends object>(
  current: T,
): T & { security: ReadonlyArray<Record<string, string[]>> } {
  return {
    ...current,
    security: [{ [SECURITY_DEVICE_TOKEN]: [] }, { [SECURITY_APP_JWT]: [] }],
  };
}

/** 上游条目 */
const upstreamSchema = z.strictObject({
  /** DoH `https://` / DoT `tls://` 地址 */
  url: z.string(),
  /** 传输方式 */
  protocol: z.enum(["doh", "dot"]),
  /** `preset` / `custom` */
  source: z.enum(["preset", "custom"]),
});

/** 网络策略 DTO */
const networkPolicySchema = z.strictObject({
  /** `system` / `encrypted` */
  resolutionMode: z.enum(["system", "encrypted"]),
  /** `doh` / `dot`（`system` 下为 null） */
  dnsMode: z.enum(["doh", "dot"]).nullable(),
  /** 上游列表 */
  upstreams: z.array(upstreamSchema),
  /** 调度模式 */
  upstreamMode: z.enum(["load_balance", "parallel", "fastest_addr"]),
  /** 上游超时（1000~10000，步进 500） */
  timeoutMs: z.int(),
  /** 引导 DNS */
  bootstrapDns: z.array(z.string()),
  /** 加密失败回落上游 */
  fallbackUpstreams: z.array(z.string()),
  /** 缓存开关 */
  cacheEnabled: z.boolean(),
  /** 缓存容量（1~64 MB） */
  cacheSizeMb: z.int(),
  /** 乐观缓存 */
  cacheOptimistic: z.boolean(),
  /** 最小 TTL（秒） */
  cacheMinTtl: z.int(),
  /** 最大 TTL（秒） */
  cacheMaxTtl: z.int(),
  /** 拦截模式 */
  blockMode: z.enum(["nxdomain", "zero_ip", "custom_ip"]),
  /** 自定义拦截地址 */
  blockCustomIps: z.array(z.string()),
  /** 拦截响应 TTL（秒） */
  blockedTtlSeconds: z.int(),
  /** 是否拦截 AAAA */
  blockAaaa: z.boolean(),
  /** 与 `policyRevision` 恒等 */
  revision: z.int(),
  /** 最后写入时刻 */
  updatedAt: z.string().nullable(),
  /** 最后写入设备 */
  updatedByDeviceId: z.string().nullable(),
});

/** 服务端范围与上限 */
const limitsSchema = z.strictObject({
  /** 支持的解析方式 */
  resolutionModes: z.array(z.enum(["system", "encrypted"])),
  /** 上游条数 */
  upstreams: z.strictObject({ min: z.int(), max: z.int() }),
  /** 引导 DNS 条数 */
  bootstrapDns: z.strictObject({ min: z.int(), max: z.int() }),
  /** 回落上游条数 */
  fallbackUpstreams: z.strictObject({ min: z.int(), max: z.int() }),
  /** 超时与步进 */
  timeoutMs: z.strictObject({ min: z.int(), max: z.int(), step: z.int() }),
  /** 缓存容量 */
  cacheSizeMb: z.strictObject({ min: z.int(), max: z.int() }),
  /** TTL 秒 */
  ttlSec: z.strictObject({ min: z.int(), max: z.int() }),
  /** 自定义拦截地址条数 */
  blockCustomIps: z.strictObject({ min: z.int(), max: z.int() }),
});

/** 本端能力位 */
const capabilitiesSchema = z.strictObject({
  /** 是否允许应用（主控本机 true，子设备 false） */
  apply: z.boolean(),
  /** 是否允许测试 */
  test: z.boolean(),
  /** 上游上限（与 `limits.upstreams.max` 一致） */
  maxUpstreams: z.int(),
  /** 支持的拦截模式 */
  supportedBlockModes: z.array(z.enum(["nxdomain", "zero_ip", "custom_ip"])),
  /** 引擎能力位 */
  engineCapabilities: z.array(z.string()),
});

/** 网络策略域契约 */
export const networkContract = {
  getNetworkPolicy: oc
    .route({
      method: "GET",
      path: "/api/v1/policies/{policyId}/network-policy",
      successStatus: 200,
      summary: "读取网络策略（APP API-49）",
      description:
        "账号 `master`/`member` 或本集设备令牌可读；子设备回 `readOnly=true`、`capabilities.apply=false`。旧账号懒创建：库内无行时返回默认值不落库。响应 `Cache-Control: private, no-store`。",
      tags: ["network-policy"],
      spec: eitherAuthSpec,
    })
    .input(
      z.strictObject({
        /** 目标方案 */
        policyId: z.string().min(1).max(64),
      }),
    )
    .output(
      z.strictObject({
        /** 始终 `cloud`（本端策略不来自其它来源） */
        source: z.literal("cloud"),
        /** 是否只读 */
        readOnly: z.boolean(),
        /** 策略 DTO */
        networkPolicy: networkPolicySchema,
        /** 范围与上限 */
        limits: limitsSchema,
        /** 本端能力位 */
        capabilities: capabilitiesSchema,
        /** 能力并集 */
        capabilityUnion: z.array(z.string()),
      }),
    )
    .errors(networkErrors),

  putNetworkPolicy: oc
    .route({
      method: "PUT",
      path: "/api/v1/policies/{policyId}/network-policy",
      successStatus: 200,
      summary: "写入网络策略（APP API-49）",
      description:
        "仅账号令牌 + `master`（`member` 与子设备 403 EC-29）。`Idempotency-Key` 必填（UUIDv7）。`expectedRevision` 必须等于服务端 `policyRevision`，否则 409 EC-82。只读字段出现 422 EC-64（`data.readOnlyFields`）。`resolutionMode=system` 时上游非法不报错、原样保存；切 `encrypted` 且无上游 422 EC-64（`data.field=upstreams`）。实际变化的写入使 `policyRevision` +1；无变化的重复写不递增。10 次/分钟/账号。",
      tags: ["network-policy"],
      spec: appJwtSpec,
    })
    .input(
      networkPolicyPutSchema.extend({
        /** 目标方案（路径参数） */
        policyId: z.string().min(1).max(64),
      }),
    )
    .output(
      z.strictObject({
        /** 写入后的策略 DTO */
        networkPolicy: networkPolicySchema,
        /** 服务端 `policyRevision` */
        revision: z.int(),
        /** 应用时刻 */
        appliedAt: z.string(),
        /** `pending`（等待设备确认）/ `acked`（主控本机立即） */
        ackState: z.enum(["pending", "acked"]),
        /** 能力并集 */
        capabilityUnion: z.array(z.string()),
        /** 是否命中幂等重放 */
        replayed: z.boolean(),
      }),
    )
    .errors(networkErrors),
} as const;

/** GET 响应 `limits` 的冻结值（handler 与测试共用） */
export const NETWORK_POLICY_LIMITS_PAYLOAD = NETWORK_POLICY_LIMITS;

/** GET 响应 `capabilityUnion` 的冻结值 */
export const NETWORK_CAPABILITY_UNION = CAPABILITY_UNION;
