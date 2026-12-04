/**
 * Admin 端规则数据 oRPC Procedure 实现（issue #110 Part 2，US-M1~M5）。
 *
 * contract-first：契约见 ./admin-contracts（REST 映射 /api/rpc/rule-data* + 文档
 * 元数据），本文件仅实现。RPC 通道路径 /api/rpc/ruleDataAdmin/*（Admin UI 经
 * client.ts 消费）不变。
 *
 * 鉴权：better-auth 会话（模板 requirePermission）+ `internal:rule-data:*`
 * fail-closed 权限点（read=查看/预览/下载，manage=删除）。
 * 审计：模板 recordAudit（operator=会话用户，target=user:fileId）。
 * 中间件双基座（#128）：impl 无中间件构建 router，proc 叶子基座注入 authMiddleware。
 */
import { implement, ORPCError } from "@orpc/server";

import { recordAudit } from "@/lib/audit";
import type { Context } from "@/server/context";
import { attachPermissionMeta } from "@/server/contracts/permissions";
import { authMiddleware, requirePermission } from "@/server/middlewares";

import { ruleDataAdminContract } from "./admin-contracts";
import { RULE_DATA_DOWNLOAD_TTL_SECONDS } from "./quota";
import { getRuleDataRuntime } from "./runtime";
import { RuleDataError, readObjectText, resolveReadAccessUrl } from "./service";

/** 内部权限点（§4.5.3 保留命名空间；模板 can() 对未注册 internal:* fail-closed） */
export const RULE_DATA_PERMS = {
  read: "internal:rule-data:read",
  manage: "internal:rule-data:manage",
} as const;

/** 预览服务端拉取对象的签名 TTL（秒）——短于下载（预览仅取前 50 行，不外发 URL） */
const RULE_DATA_PREVIEW_FETCH_TTL_SECONDS = 60;

/** 预览最大行数（需求 §4.2/§5.1：仅前 50 行，服务端截断） */
const RULE_DATA_PREVIEW_MAX_LINES = 50;

/** RuleDataError → ORPCError（字面量分支） */
function throwMapped(error: RuleDataError): never {
  switch (error.code) {
    case "NAME_TAKEN":
    case "VALIDATION_ERROR":
      throw new ORPCError("VALIDATION_ERROR", { message: error.message });
    case "CURSOR_INVALID":
      throw new ORPCError("EC-55", {
        message: error.message,
        data: { field: "cursor", reason: "malformed" },
      });
    case "QUOTA_EXCEEDED":
      throw new ORPCError("QUOTA_EXCEEDED", { message: error.message });
    case "STORAGE_UNAVAILABLE":
      throw new ORPCError("STORAGE_UNAVAILABLE", { message: error.message });
    case "NOT_FOUND":
      throw new ORPCError("NOT_FOUND", { message: error.message });
  }
}

/** 统一领域错误转换（Admin 通道）。必须 await：RuleDataError 均自异步 store 调用抛出，不 await 则映射失效（500 逃逸） */
async function runOrThrow<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof RuleDataError) return throwMapped(error);
    throw error;
  }
}

/** 路由构建基座（**无中间件**——router 构建不得重复注入，#128 同款口径） */
const impl = implement(attachPermissionMeta(ruleDataAdminContract)).$context<Context>();
/** 叶子构建基座（#141：扩展未走模板 implement().use() 链，authMiddleware 必须经此注入——缺失则 context.user 恒空，任何会话都 401） */
const proc = impl.use(authMiddleware);

/**
 * Admin 端规则数据契约实现（各 procedure 按权限点叠加中间件）。
 */
export const ruleDataAdminRouter = impl.router({
  stats: proc.stats.use(requirePermission(RULE_DATA_PERMS.read)).handler(async () => {
    const runtime = await getRuleDataRuntime();
    return runOrThrow(() => runtime.store.adminStats());
  }),

  list: proc.list.use(requirePermission(RULE_DATA_PERMS.read)).handler(async ({ input }) => {
    const runtime = await getRuleDataRuntime();
    const page = await runtime.store.adminList({
      userId: input.userId,
      cursor: input.cursor ?? null,
      limit: input.limit ?? 20,
    });
    const items = input.name
      ? page.items.filter((r) => r.name.toLowerCase().includes(input.name!.toLowerCase()))
      : page.items;
    return { items, nextCursor: page.nextCursor };
  }),

  preview: proc.preview.use(requirePermission(RULE_DATA_PERMS.read)).handler(async ({ input }) => {
    const runtime = await getRuleDataRuntime();
    const row = await runtime.store.findById(input.id);
    if (!row) throw new RuleDataError("NOT_FOUND", "资源不存在");
    const owner = await runtime.store.adminList({
      userId: row.userId,
      cursor: null,
      limit: 1,
    });
    const userEmail = owner.items[0]?.userEmail ?? null;
    // 服务端拉取对象文本（预签名 URL 不出服务端；local 驱动直读本地卷），仅取前 50 行
    const text = await runOrThrow(() =>
      readObjectText(runtime.storage, row.objectKey, RULE_DATA_PREVIEW_FETCH_TTL_SECONDS),
    );
    const allLines = text.split("\n");
    return {
      file: {
        id: row.id,
        userId: row.userId,
        userEmail,
        name: row.name,
        version: row.version,
        sizeBytes: row.sizeBytes,
        lineCount: row.lineCount,
        sha256: row.sha256,
        lastDeviceId: row.lastDeviceId,
        createdAtIso: row.createdAt.toISOString(),
        updatedAtIso: row.updatedAt.toISOString(),
      },
      lines: allLines.slice(0, RULE_DATA_PREVIEW_MAX_LINES),
      truncated: allLines.length > RULE_DATA_PREVIEW_MAX_LINES,
    };
  }),

  downloadUrl: proc.downloadUrl
    .use(requirePermission(RULE_DATA_PERMS.read))
    .handler(async ({ input }) => {
      const runtime = await getRuleDataRuntime();
      const row = await runtime.store.findById(input.id);
      if (!row) throw new RuleDataError("NOT_FOUND", "资源不存在");
      // 预签名优先（s3 私有读 TTL 300s）；local 驱动回退站内公开路径（单一来源回退语义）
      const url = resolveReadAccessUrl(
        runtime.storage,
        row.objectKey,
        RULE_DATA_DOWNLOAD_TTL_SECONDS,
      );
      await recordAudit("DOWNLOAD", "rule-file", row.id, `下载规则文件 name=${row.name}`);
      return {
        downloadUrl: url,
        expiresAt: new Date(Date.now() + RULE_DATA_DOWNLOAD_TTL_SECONDS * 1000).toISOString(),
      };
    }),

  remove: proc.remove.use(requirePermission(RULE_DATA_PERMS.manage)).handler(async ({ input }) => {
    const runtime = await getRuleDataRuntime();
    const row = await runtime.store.findById(input.id);
    if (!row) throw new RuleDataError("NOT_FOUND", "资源不存在");
    try {
      await runtime.storage.deleteObject(row.objectKey);
    } catch {
      throw new ORPCError("STORAGE_UNAVAILABLE", { message: "对象删除失败，请稍后重试" });
    }
    await runtime.store.remove(row.id);
    await recordAudit(
      "DELETE",
      "rule-file",
      row.id,
      `删除规则文件 name=${row.name} user=${row.userId}${input.reason ? ` 原因=${input.reason}` : ""}`,
    );
  }),
});
