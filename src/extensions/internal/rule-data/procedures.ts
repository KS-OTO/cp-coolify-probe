/**
 * App 端规则数据 oRPC Procedure 实现（issue #110 §3，US-A1~A5）。
 *
 * - 鉴权：appAuthMiddleware（路线 A：Bearer better-auth JWT + JWKS，§2.6）
 * - 限流：写操作 per-user 6 次/分钟（D-1）；读端点 per-token（sub + device）
 *   100 次/分钟（Phase 7）；错误契约 §2.4（模糊化）
 * - 审计：写/下载操作入 operation_logs（§5.3）
 */
import { implement, ORPCError } from "@orpc/server";

import { nanoid } from "nanoid";

import type { Context } from "@/server/context";
import { attachPermissionMeta } from "@/server/contracts/permissions";

import { recordRuleDataAudit } from "./audit";
import { LEGACY_RULE_WRITE_RETIRED, ruleDataContract, ruleDataErrors } from "./contracts";
import { appAuthMiddleware } from "./middleware";
import { RULE_DATA_WRITE_RATE_LIMIT, RULE_DATA_WRITE_WINDOW_MS } from "./quota";
import { assertReadRateLimit } from "./read-rate-limit";
import { getRuleDataRuntime } from "./runtime";
import {
  RuleDataError,
  getRuleFileDownloadUrl,
  listRuleFiles,
  toRuleFile,
  uploadRuleFile,
} from "./service";

/** 写操作滑窗限流器（per-user 6/min；单进程内存，多实例 P2 换 Redis——对齐模板口径） */
const writeBuckets = new Map<string, number[]>();

/** 写限流判定（窗口 6/min；超限抛 RATE_LIMITED） */
function assertWriteRateLimit(userId: string): void {
  const now = Date.now();
  const windowStart = now - RULE_DATA_WRITE_WINDOW_MS;
  const bucket = (writeBuckets.get(userId) ?? []).filter((t) => t > windowStart);
  if (bucket.length >= RULE_DATA_WRITE_RATE_LIMIT) {
    writeBuckets.set(userId, bucket);
    throw new ORPCError("RATE_LIMITED", { message: "触发限流" });
  }
  bucket.push(now);
  writeBuckets.set(userId, bucket);
}
/**
 * v1.2 legacy 写接口退役守卫（P5-03）。
 *
 * @remarks
 * `PUT`/`DELETE /api/v1/rules/{id}` 已被 v2.0 条目接口取代；鉴权先过，
 * 再回 403 `EC-45`（目录无 410 语义码），`data` 给端侧可编程的退役标记与后继路径。
 *
 * @throws {@link ORPCError} `EC-45`
 */
function assertLegacyWriteRetired(): never {
  throw new ORPCError(LEGACY_RULE_WRITE_RETIRED.code, {
    message: ruleDataErrors["EC-45"].message,
    data: {
      feature: LEGACY_RULE_WRITE_RETIRED.feature,
      state: LEGACY_RULE_WRITE_RETIRED.state,
      successor: LEGACY_RULE_WRITE_RETIRED.successor,
    },
  });
}

/** RuleDataError → ORPCError（code 字面量逐分支抛出，保证类型与 HTTP 映射精确） */
function throwMapped(error: RuleDataError): never {
  switch (error.code) {
    case "NAME_TAKEN":
    case "VALIDATION_ERROR":
      throw new ORPCError("VALIDATION_ERROR", { message: error.message });
    case "QUOTA_EXCEEDED":
      throw new ORPCError("QUOTA_EXCEEDED", {
        message: error.message,
        data: error.quota ? { quota: error.quota } : undefined,
      });
    case "STORAGE_UNAVAILABLE":
      throw new ORPCError("STORAGE_UNAVAILABLE", { message: error.message });
    case "NOT_FOUND":
      throw new ORPCError("NOT_FOUND", { message: error.message });
    case "CURSOR_INVALID":
      throw new ORPCError("EC-55", {
        message: error.message,
        data: { field: "cursor", reason: "malformed" },
      });
  }
}

/** 包装领域调用：RuleDataError → ORPCError */
async function runOrThrow<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof RuleDataError) throwMapped(error);
    throw error;
  }
}

/** App 端契约实现基座（注入模板 Context + App 鉴权中间件） */
const impl = implement(attachPermissionMeta(ruleDataContract))
  .$context<Context>()
  .use(appAuthMiddleware);

/**
 * App 端规则数据路由（五端点；REST 映射 /api/v1/rules*）。
 *
 * 挂载：src/app/api/v1/(internal)/[[...rest]]/route.ts（OpenAPIHandler）。
 */
export const ruleDataRouter = {
  upload: impl.upload.handler(async ({ context, input }) => {
    if (!context.app) throw new ORPCError("UNAUTHORIZED", { message: "未登录或凭证无效" });
    assertWriteRateLimit(context.app.userId);
    const bytes = new Uint8Array(await input.file.arrayBuffer());
    const runtime = await getRuleDataRuntime();
    const result = await runOrThrow(() =>
      uploadRuleFile(runtime.store, runtime.storage, {
        userId: context.app.userId,
        deviceId: context.app.deviceId,
        fileName: input.name ?? null,
        bytes,
        fileId: nanoid(21),
      }),
    );
    await recordRuleDataAudit({
      action: "upload",
      userId: context.app.userId,
      fileId: result.file.id,
      fileName: result.file.name,
      deviceId: context.app.deviceId,
      headers: context.headers,
    });
    return result;
  }),

  list: impl.list.handler(async ({ context, input }) => {
    if (!context.app) throw new ORPCError("UNAUTHORIZED", { message: "未登录或凭证无效" });
    assertReadRateLimit(context.app);
    const runtime = await getRuleDataRuntime();
    return runOrThrow(async () => {
      const page = await listRuleFiles(runtime.store, {
        userId: context.app.userId,
        cursor: input.cursor ?? null,
        limit: input.limit ?? 20,
      });
      return { ...page, items: page.items.map(toRuleFile) };
    });
  }),

  downloadUrl: impl.downloadUrl.handler(async ({ context, input }) => {
    if (!context.app) throw new ORPCError("UNAUTHORIZED", { message: "未登录或凭证无效" });
    assertReadRateLimit(context.app);
    const runtime = await getRuleDataRuntime();
    const result = await runOrThrow(() =>
      getRuleFileDownloadUrl(runtime.store, runtime.storage, {
        userId: context.app.userId,
        fileId: input.id,
      }),
    );
    await recordRuleDataAudit({
      action: "download",
      userId: context.app.userId,
      fileId: input.id,
      deviceId: context.app.deviceId,
      headers: context.headers,
    });
    return result;
  }),

  overwrite: impl.overwrite.handler(async ({ context }) => {
    if (!context.app) throw new ORPCError("UNAUTHORIZED", { message: "未登录或凭证无效" });
    assertLegacyWriteRetired();
  }),

  remove: impl.remove.handler(async ({ context }) => {
    if (!context.app) throw new ORPCError("UNAUTHORIZED", { message: "未登录或凭证无效" });
    assertLegacyWriteRetired();
  }),
};
