/**
 * 网络策略过程实现（P2-04：APP API-49）。
 *
 * 顺序（APP 明文）：鉴权与归属 → 只读字段 → 语义校验 → 幂等键 → 频控 → 事务写入（CAS）。
 * 读接口双通道（账号 master/member 与本集设备令牌）；写接口仅账号 master。
 */
import { ORPCError, implement } from "@orpc/server";

import { readDevice } from "@/data/devices";
import { runIdempotent } from "@/data/idempotency";
import {
  NetworkPolicyDomainError,
  readNetworkPolicyRow,
  saveNetworkPolicy,
} from "@/data/network-policy";
import { readPolicy } from "@/data/policies";
import { deviceOrAccountAuthMiddleware } from "@/extensions/internal/devices/middleware";
import {
  NETWORK_CAPABILITY_UNION,
  NETWORK_ERROR_CODES,
  NETWORK_POLICY_LIMITS_PAYLOAD,
  networkContract,
  networkErrors,
} from "@/extensions/internal/network/contracts";
import { writeOperationAudit } from "@/extensions/internal/operation-audit";
import type { AppAuthContext } from "@/extensions/internal/rule-data/app-auth";
import {
  invalidField,
  requireIdempotencyKey,
  requireMasterAccount,
  takeRateLimit,
  type AppWriteErrorCodes,
} from "@/extensions/internal/shared/app-write";
import {
  CAPABILITY_UNION,
  NETWORK_POLICY_DEFAULTS,
  NETWORK_POLICY_LIMITS,
  type NetworkPolicyDto,
  type NetworkPolicyProblem,
} from "@/lib/contract/network-policy";
import { validateNetworkPolicyInput } from "@/lib/contract/network-policy-validate";
import { createSlidingWindowLimiter } from "@/lib/contract/rate-limit";
import type { DevicePrincipal } from "@/server/auth/device-token";
import type { Context } from "@/server/context";

/** 写端点标识（幂等作用域按 `AP-68`：accountId + endpoint + key） */
const PUT_ENDPOINT = "PUT /api/v1/policies/{policyId}/network-policy";
/** 写频控：10 次/分钟/账号 */
const WRITE_LIMIT_MAX = 10;
const WRITE_WINDOW_MS = 60_000;
const WRITE_LIMIT = createSlidingWindowLimiter({
  limit: WRITE_LIMIT_MAX,
  windowMs: WRITE_WINDOW_MS,
});

/** 写侧错误码集合 */
const WRITE_CODES: AppWriteErrorCodes = {
  notAuthenticated: NETWORK_ERROR_CODES.notAuthenticated,
  forbidden: NETWORK_ERROR_CODES.forbidden,
  invalidField: NETWORK_ERROR_CODES.invalid,
  replay: NETWORK_ERROR_CODES.replay,
  rateLimited: NETWORK_ERROR_CODES.rateLimited,
};

/** 双通道上下文（`deviceOrAccountAuthMiddleware` 注入） */
interface NetworkContext extends Context {
  device: DevicePrincipal | null;

  app: AppAuthContext | null;
}
/** 429 子码：端侧据此与其它域限流分开倒计时 */
const NETWORK_WRITE_RATE_LIMITED = "NETWORK_WRITE_RATE_LIMITED";

/**
 * 消耗一次写频控（超限抛 429 + 子码）。
 *
 * @param context - 请求上下文（取响应头）
 * @param accountId - 频控主体（账号）
 */
function takeWriteLimit(context: Context, accountId: string): void {
  takeRateLimit(
    WRITE_LIMIT,
    WRITE_CODES,
    `acct:${accountId}`,
    context.resHeaders,
    NETWORK_WRITE_RATE_LIMITED,
  );
}

/**
 * 清空写频控（测试专用）。
 */
export function resetNetworkRateLimits(): void {
  WRITE_LIMIT.reset();
}

/**
 * 构造域错误。
 *
 * @param code - 错误码
 * @param data - 附加数据
 * @returns oRPC 错误
 */
function networkError(
  code: string,
  data?: Record<string, unknown>,
): ORPCError<string, Record<string, unknown>> {
  const known = Object.entries(networkErrors).find(([key]) => key === code)?.[1];
  const message = known?.message ?? "请求失败";
  return new ORPCError(code, { message, data: data ?? {} });
}

/**
 * 403：方案不存在或不属于当前账号（不泄露存在性）。
 *
 * @returns oRPC 错误
 */
function forbidden(): ORPCError<string, Record<string, unknown>> {
  return networkError(NETWORK_ERROR_CODES.forbidden);
}

/**
 * 校验语义问题并抛首个错误（`EC-66` 优先）。
 *
 * @param problems - 问题列表
 * @throws {@link ORPCError} 422 `EC-64`/`EC-66`
 */
function assertNoProblems(problems: NetworkPolicyProblem[]): void {
  if (problems.length === 0) return;
  const first = problems.find((item) => item.code === "EC-66") ?? problems[0];
  if (first === undefined) return;
  const code =
    first.code === "EC-66" ? NETWORK_ERROR_CODES.unsafeUrl : NETWORK_ERROR_CODES.fieldInvalid;
  throw networkError(code, { field: first.field, reason: first.reason, problems });
}

/**
 * 解析调用者账号（设备通道取绑定账号，账号通道确保映射存在）。
 *
 * @param context - 双通道上下文
 * @returns 账号标识
 * @throws {@link ORPCError} 401 `EC-03` / 403 `EC-29`
 */
async function resolveAccountId(context: NetworkContext): Promise<string> {
  if (context.device !== null) {
    const accountId = context.device.accountId;
    if (accountId === null || accountId === "") throw forbidden();
    return accountId;
  }
  const app = context.app;
  if (app === null) throw networkError(NETWORK_ERROR_CODES.notAuthenticated);
  return app.userId;
}

/**
 * 读取并校验方案归属。
 *
 * @param policyId - 方案标识
 * @param accountId - 调用者账号
 * @returns 方案记录
 * @throws {@link ORPCError} 403 `EC-29`
 */
async function requireOwnedPolicy(policyId: string, accountId: string) {
  const policy = await readPolicy(policyId);
  if (policy === null || policy.accountId !== accountId) throw forbidden();
  return policy;
}

/**
 * 判定当前调用者能否在本机应用（子设备与 member 均 false）。
 *
 * @param context - 双通道上下文
 * @returns 是否可应用
 */
async function canApply(context: NetworkContext): Promise<boolean> {
  if (context.device !== null) return false;
  const app = context.app;
  if (app === null) return false;
  if (app.deviceId === null) return true;
  const device = await readDevice(app.deviceId);
  return device?.status === "active" && device.role === "master";
}

/**
 * 组装 DTO（无行时回落默认值）。
 *
 * @param policyId - 方案标识
 * @param revision - 服务端 `policyRevision`
 * @returns 策略 DTO
 */
async function loadDto(policyId: string, revision: number): Promise<NetworkPolicyDto> {
  const row = await readNetworkPolicyRow(policyId);
  if (row === null) return { ...NETWORK_POLICY_DEFAULTS, revision };
  return {
    resolutionMode: row.resolutionMode,
    dnsMode: row.dnsMode,
    upstreams: row.upstreams,
    upstreamMode: row.upstreamMode,
    timeoutMs: row.timeoutMs,
    bootstrapDns: row.bootstrapDns,
    fallbackUpstreams: row.fallbackUpstreams,
    cacheEnabled: row.cacheEnabled,
    cacheSizeMb: row.cacheSizeMb,
    cacheOptimistic: row.cacheOptimistic,
    cacheMinTtl: row.cacheMinTtl,
    cacheMaxTtl: row.cacheMaxTtl,
    blockMode: row.blockMode,
    blockCustomIps: row.blockCustomIps,
    blockedTtlSeconds: row.blockedTtlSeconds,
    blockAaaa: row.blockAaaa,
    revision,
    updatedAt: row.updatedAt?.toISOString() ?? null,
    updatedByDeviceId: row.updatedByDeviceId,
  };
}

/**
 * DAL 错误 → 契约错误。
 *
 * @param error - 任意错误
 * @returns 待抛出的契约错误
 */
/** 策略领域错误 → 对外错误。 */
function mapNetworkPolicyError(error: NetworkPolicyDomainError): unknown {
  if (error.code === "POLICY_NOT_FOUND") return forbidden();
  if (error.code === "ARCHIVED") {
    return invalidField(NETWORK_ERROR_CODES.invalid, "policyId", "archived");
  }
  return networkError(NETWORK_ERROR_CODES.revisionConflict, {
    reason: "policy_revision_conflict",
    currentRevision: error.currentRevision,
  });
}

function mapDomainError(error: unknown): unknown {
  if (error instanceof NetworkPolicyDomainError) return mapNetworkPolicyError(error);
  if (error instanceof Error && error.name === "IdempotencyDomainError") {
    return networkError(NETWORK_ERROR_CODES.replay);
  }
  return error;
}

const impl = implement(networkContract).$context<Context>().use(deviceOrAccountAuthMiddleware);

export const networkProcedures = {
  getNetworkPolicy: impl.getNetworkPolicy.handler(async ({ input, context }) => {
    const ctx = context;
    const accountId = await resolveAccountId(ctx);
    const policy = await requireOwnedPolicy(input.policyId, accountId);
    const dto = await loadDto(input.policyId, policy.policyRevision);

    return {
      source: "cloud" as const,
      readOnly: ctx.device !== null || policy.status !== "active",
      networkPolicy: dto,
      limits: {
        ...NETWORK_POLICY_LIMITS_PAYLOAD,
        resolutionModes: [...NETWORK_POLICY_LIMITS_PAYLOAD.resolutionModes],
      },
      capabilities: {
        apply: await canApply(ctx),
        test: false,
        maxUpstreams: NETWORK_POLICY_LIMITS.upstreams.max,
        supportedBlockModes: ["nxdomain", "zero_ip", "custom_ip"],
        engineCapabilities: [...CAPABILITY_UNION],
      },
      capabilityUnion: [...NETWORK_CAPABILITY_UNION],
    };
  }),

  putNetworkPolicy: impl.putNetworkPolicy.handler(async ({ input, context }) => {
    const ctx = context;
    if (ctx.device !== null) throw forbidden();
    const app = ctx.app;
    if (app === null) throw networkError(NETWORK_ERROR_CODES.notAuthenticated);

    const accountId = await requireMasterAccount({ ...ctx, app }, WRITE_CODES);
    await requireOwnedPolicy(input.policyId, accountId);

    const { problems, policy: config, readOnlyFields } = validateNetworkPolicyInput(input);
    if (readOnlyFields.length > 0) {
      throw networkError(NETWORK_ERROR_CODES.fieldInvalid, {
        field: "readOnlyFields",
        reason: "read_only_field",
        readOnlyFields,
      });
    }
    assertNoProblems(problems);

    const key = requireIdempotencyKey(WRITE_CODES, context.headers);
    const deviceId = app.deviceId;
    try {
      const result = await runIdempotent({
        scope: `acct:${accountId}`,
        endpoint: PUT_ENDPOINT,
        key,
        requestHash: JSON.stringify({ policyId: input.policyId, config }),
        run: async (client) => {
          takeWriteLimit(context, accountId);
          const now = new Date();
          const saved = await saveNetworkPolicy({
            policyId: input.policyId,
            config,
            deviceId,
            expectedRevision: input.expectedRevision,
            now,
            client,
          });
          await writeOperationAudit({
            action: "network-policy.update",
            resource: "rule_set",
            targetId: input.policyId,
            summary: saved.changed ? `更新网络策略 r${saved.revision}` : "网络策略无变化",
            actorRole: "app-account",
            status: "success",
            metadata: { changed: saved.changed, revision: saved.revision },
          });
          return {
            code: "OK",
            body: {
              networkPolicy: saved.policy,
              revision: saved.revision,
              appliedAt: now.toISOString(),
              ackState: deviceId === null ? ("pending" as const) : ("acked" as const),
              capabilityUnion: [...NETWORK_CAPABILITY_UNION],
            },
          };
        },
      });
      return { ...result.body, replayed: result.replayed };
    } catch (error) {
      const mapped = mapDomainError(error);
      throw mapped === error ? error : mapped;
    }
  }),
};
