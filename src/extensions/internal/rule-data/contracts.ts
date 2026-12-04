/**
 * App 端规则数据 oRPC Contract（issue #110 §3.3，内部层）。
 *
 * contract-first：REST 映射 /api/v1/rules*（D-4），错误码见 §2.4（模糊化）。
 * 内部契约不入 src/server/contracts/（那是导出面）。
 */
import { oc } from "@orpc/contract";

// ⚠️ side-effect 原型扩展：oc.route 由此挂载（缺失则运行时 p.oc.route undefined，
// 参考 src/server/schemas/common.ts 同款约定）
import "@orpc/openapi/extensions/route";

import { z } from "zod";

import { SECURITY_APP_JWT } from "./openapi-base";

/** 域错误码（本域 procedure 可能抛出的全集；未声明会被降级为 500） */
export const ruleDataErrors = {
  UNAUTHORIZED: { message: "未登录或凭证无效" },
  FORBIDDEN_BANNED: { message: "账号已禁用" },
  NOT_FOUND: { message: "资源不存在（越权时模糊返回）" },
  VALIDATION_ERROR: { message: "输入校验失败" },
  QUOTA_EXCEEDED: { message: "文件数已达配额上限" },
  RATE_LIMITED: { message: "触发限流" },
  STORAGE_UNAVAILABLE: { message: "存储暂不可用" },
  "EC-45": { message: "该接口在 v2.0 已下线，请改用策略条目接口" },
} as const;

/**
 * v1.2 legacy 写接口的退役标记。
 *
 * @remarks
 * `PUT`/`DELETE /api/v1/rules/{id}` 由 v2.0 的条目接口（API-20~22）取代。
 * 目录里没有 410 语义的错误码（`EC-45 FEATURE-DISABLED` 是 **403**），
 * 故退役响应取 403 `EC-45` + `data.state="retired"`，与冻结目录保持一致。
 */
export const LEGACY_RULE_WRITE_RETIRED = {
  code: "EC-45",
  feature: "legacy_rule_writes",
  state: "retired",
  successor: "/api/v1/policies/{policyId}/entries",
} as const;

/** 非通用错误码 → HTTP 状态（挂载点 OpenAPIHandler 需合并此映射） */
export const RULE_DATA_ERROR_STATUS_MAP: Record<string, number> = {
  FORBIDDEN_BANNED: 403,
  VALIDATION_ERROR: 422,
  QUOTA_EXCEEDED: 422,
  STORAGE_UNAVAILABLE: 503,
  "EC-55": 422,
  "EC-45": 403,
};

/** 文件元数据（App 端输出） */
export const ruleFileSchema = z.object({
  id: z.string().describe("文件记录 ID"),
  name: z.string().describe("文件名"),
  version: z.number().int().min(1).describe("版本（覆盖自增）"),
  sizeBytes: z.number().int().min(0).describe("字节大小"),
  lineCount: z.number().int().min(0).describe("行数"),
  sha256: z.string().length(64).describe("内容指纹（hex）"),
  lastDeviceId: z.string().nullable().describe("最近写入设备"),
  createdAtIso: z.string().describe("创建时间（ISO）"),
  updatedAtIso: z.string().describe("更新时间（ISO）"),
});

const quotaSchema = z.object({
  used: z.number().int().describe("已用文件数"),
  max: z.number().int().describe("配额上限"),
});

/**
 * App JWT 安全声明（oRPC OpenAPIMeta.spec 回调——管理面 protectedSpec 的 App 面对位）。
 *
 * 契约层唯一来源：generator 只消费本声明（W2/R7 口径）；App 面端点全部受保护，
 * 不存在 security: [] 公开路径。
 *
 * @param current - oRPC 生成器产出的最终 operation 对象
 * @returns 附加 better-auth JWT security 声明后的 operation 对象
 */
function appJwtSpec<T extends object>(
  current: T,
): T & {
  security: ReadonlyArray<Record<string, string[]>>;
} {
  return { ...current, security: [{ [SECURITY_APP_JWT]: [] }] };
}

/** App 五端点契约集合（US-A1~A5） */
export const ruleDataContract = {
  /** US-A1 上传（multipart） */
  upload: oc
    .route({
      method: "POST",
      path: "/api/v1/rules",
      successStatus: 201,
      summary: "上传新规则文件（JSONL）",
      description:
        "上传新 JSONL 规则文件（multipart）。先校验后写入：UTF-8 无 BOM、≤5MB、≤10000 行、单行 ≤64KB；同名 422（覆盖须显式 PUT）、配额满 422（行锁内判定）；写库失败自动补偿删除已写对象。",
      tags: ["rule-data"],
      spec: appJwtSpec,
    })
    .input(
      z.object({
        file: z
          .file()
          .max(5 * 1024 * 1024)
          .describe("JSONL 规则文件（≤5MB，≤10000 行）"),
        name: z.string().max(128).optional().describe("文件名（可选；缺省 rules-YYYYMMDD.jsonl）"),
      }),
    )
    .output(z.object({ file: ruleFileSchema, quota: quotaSchema }))
    .errors(ruleDataErrors),

  /** US-A2 列表 */
  list: oc
    .route({
      method: "GET",
      path: "/api/v1/rules",
      summary: "我的规则文件列表（仅本人，keyset 分页）",
      description:
        "列出当前用户的规则文件（仅本人，keyset 游标分页：updatedAt+id 降序），出参同时返回配额视图（used/max）；cursor 来自上一页 nextCursor。",
      tags: ["rule-data"],
      spec: appJwtSpec,
    })
    .input(
      z.object({
        cursor: z.string().optional().describe("分页游标"),
        limit: z.coerce.number().int().min(1).max(50).optional().describe("页大小（默认 20）"),
      }),
    )
    .output(
      z.object({
        items: z.array(ruleFileSchema),
        nextCursor: z.string().nullable(),
        quota: quotaSchema,
      }),
    )
    .errors(ruleDataErrors),

  /** US-A3 下载（预签名 URL） */
  downloadUrl: oc
    .route({
      method: "GET",
      path: "/api/v1/rules/{id}/download",
      summary: "获取下载预签名 URL（TTL 300s）",
      description:
        "获取指定文件的预签名下载 URL（TTL 300 秒，COS 私有读）。仅本人资源，他人/不存在 id 统一 404（不泄露资源存在性）；签名 URL 含临时凭证，勿写入日志。",
      tags: ["rule-data"],
      spec: appJwtSpec,
    })
    .input(z.object({ id: z.string().min(1).describe("文件记录 ID") }))
    .output(
      z.object({
        downloadUrl: z.string().describe("预签名 URL（勿入日志）"),
        expiresAt: z.string().describe("过期时间（ISO）"),
      }),
    )
    .errors(ruleDataErrors),

  /** US-A4 覆盖 */
  overwrite: oc
    .route({
      method: "PUT",
      path: "/api/v1/rules/{id}",
      summary: "覆盖更新规则文件（version+1，旧对象即删）",
      description:
        "覆盖更新指定文件：行锁 FOR UPDATE 内判定，sha256 幂等（内容未变化不产生新版本），version+1 且旧对象即删（v1 不保留历史版本）；新内容校验规则与上传一致。",
      tags: ["rule-data"],
      spec: appJwtSpec,
    })
    .input(
      z.object({
        id: z.string().min(1).describe("文件记录 ID"),
        file: z
          .file()
          .max(5 * 1024 * 1024)
          .describe("新内容（JSONL）"),
      }),
    )
    .output(z.object({ file: ruleFileSchema, quota: quotaSchema }))
    .errors(ruleDataErrors),

  /** US-A5 删除 */
  remove: oc
    .route({
      method: "DELETE",
      successStatus: 204,
      path: "/api/v1/rules/{id}",
      summary: "删除规则文件（表行 + 对象）",
      description:
        "删除指定文件（存储对象 + 表行）。仅本人资源，他人/不存在 id 统一 404；对象删除失败时保留表行供重试并返回 503 STORAGE_UNAVAILABLE。写操作限流 6 次/分钟。",
      tags: ["rule-data"],
      spec: appJwtSpec,
    })
    .input(z.object({ id: z.string().min(1).describe("文件记录 ID") }))
    .errors(ruleDataErrors),
};
