/**
 * Admin 端规则数据 oRPC Contract（issue #110 Part 2，US-M1~M5，内部层）。
 *
 * contract-first：REST 映射 /api/rpc/rule-data*（管理面 OpenAPI 通道），RPC 通道
 * 路径仍为 /api/rpc/ruleDataAdmin/*（Admin UI 经 client.ts 消费，不受影响）。
 * 元数据遵循 docs/API文档撰写规范.md §二：tags/summary/description/successDescription/
 * spec（protectedSpec 双通道）+ 字段级 describe/examples + 共享 DTO 组件化。
 *
 * 错误声明仅挂 commonErrors：本域 STORAGE_UNAVAILABLE 等码属内部层
 * （RULE_DATA_ERROR_STATUS_MAP 随 /api/v1 挂载点合并），管理面 REST 通道未映射的
 * 存储类错误由 HTTP 500 兜底；RPC 通道（Admin UI 实际消费方）携带完整业务 code。
 */
import { oc } from "@orpc/contract";

// ⚠️ side-effect 原型扩展：oc.route 由此挂载（缺失则运行时 p.oc.route undefined，
// 参考 src/server/schemas/common.ts 同款约定）
import "@orpc/openapi/extensions/route";

import { z } from "zod";

import { protectedSpec } from "@/server/contracts/security";
import { commonErrors } from "@/server/schemas/common";

/** 域标签（spec-base.ts tags 数组同步登记释义；contract-check EXPECTED_DOMAIN_PREFIXES 同步前缀） */
const RULE_DATA_TAG = "rule-data";

/** 文件元数据（Admin 视图：App 字段 + 归属用户邮箱；list 与 preview 共用 → 组件化） */
const ruleFileAdminSchema = z
  .object({
    id: z
      .string()
      .min(1)
      .meta({ examples: ["V1StGXR8_Z5jdHi6B-myT"] })
      .describe("文件记录 ID（Nano ID 21）"),
    userId: z
      .string()
      .min(1)
      .meta({ examples: ["V1StGXR8_Z5jdHi6B-myT"] })
      .describe("归属用户 ID"),
    userEmail: z
      .string()
      .nullable()
      .meta({ examples: ["zhang@example.com"] })
      .describe("归属用户邮箱（未注册邮箱时 null）"),
    name: z
      .string()
      .max(128)
      .meta({ examples: ["稳健配置规则.jsonl"] })
      .describe("用户可读文件名"),
    version: z
      .number()
      .int()
      .min(1)
      .meta({ examples: [3] })
      .describe("版本（覆盖自增，v1 不保留历史）"),
    sizeBytes: z
      .number()
      .int()
      .min(0)
      .meta({ examples: [20480] })
      .describe("字节大小（≤5MB）"),
    lineCount: z
      .number()
      .int()
      .min(0)
      .meta({ examples: [120] })
      .describe("行数（≤10000）"),
    sha256: z
      .string()
      .length(64)
      .meta({ examples: ["3a7bd3e2360a3d29eea436fcfb7e44c735d117c42d1c1835420a6c850993b3a0"] })
      .describe("内容指纹（hex 64，幂等判定）"),
    lastDeviceId: z
      .string()
      .nullable()
      .meta({ examples: ["device-abc123"] })
      .describe("最近写入设备标识（X-Device-Id）"),
    createdAtIso: z
      .string()
      .meta({ examples: ["2026-01-15T08:30:00Z"] })
      .describe("创建时间（ISO 8601 UTC）"),
    updatedAtIso: z
      .string()
      .meta({ examples: ["2026-01-20T12:00:00Z"] })
      .describe("最近更新时间（ISO 8601 UTC）"),
  })
  .meta({ id: "RuleFileAdmin" });

/** Admin 统计卡输出 */
const adminStatsOutputSchema = z.object({
  files: z
    .number()
    .int()
    .min(0)
    .meta({ examples: [128] })
    .describe("规则文件总数"),
  users: z
    .number()
    .int()
    .min(0)
    .meta({ examples: [36] })
    .describe("涉及用户数（去重）"),
  totalBytes: z
    .number()
    .int()
    .min(0)
    .meta({ examples: [15728640] })
    .describe("总占用字节数"),
});

/** Admin 五操作契约集合（US-M1~M5） */
export const ruleDataAdminContract = {
  /** US-M1 统计（页面统计卡） */
  stats: oc
    .route({
      method: "GET",
      path: "/rule-data/stats",
      summary: "规则数据统计",
      description:
        "统计平台规则文件总量：文件总数、涉及用户数、总占用字节，供管理页统计卡展示。权限：internal:rule-data:read（fail-closed，未注册即全拒绝）。副作用：无（只读）。约束：聚合实时数据，非缓存近似值。",
      successDescription: "统计卡响应（files + users + totalBytes）",
      tags: [RULE_DATA_TAG],
      spec: protectedSpec,
    })
    .output(adminStatsOutputSchema)
    .errors(commonErrors),

  /** US-M1 列表（全用户，筛选 + keyset 分页） */
  list: oc
    .route({
      method: "GET",
      path: "/rule-data",
      summary: "规则文件列表（全用户）",
      description:
        "按更新时间倒序分页返回全平台用户规则文件（含归属用户邮箱），支持按归属用户精确过滤与文件名模糊筛选。权限：internal:rule-data:read。副作用：无（只读）。约束：keyset 游标分页（cursor 取自上一页 nextCursor），页大小默认 20、上限 50。",
      successDescription: "文件分页响应（items + nextCursor）",
      tags: [RULE_DATA_TAG],
      spec: protectedSpec,
    })
    .input(
      z.object({
        cursor: z.string().optional().describe("分页游标（来自上一页 nextCursor）"),
        limit: z.coerce
          .number()
          .int()
          .min(1)
          .max(50)
          .optional()
          .describe("页大小（默认 20，上限 50）"),
        userId: z.string().optional().describe("按归属用户过滤（用户详情下钻场景）"),
        name: z.string().max(128).optional().describe("文件名模糊匹配（大小写不敏感）"),
      }),
    )
    .output(
      z.object({
        items: z.array(ruleFileAdminSchema).describe("当前页文件列表"),
        nextCursor: z.string().nullable().describe("下一页游标（null 表示已到末页）"),
      }),
    )
    .errors(commonErrors),

  /** US-M2 预览（前 50 行，服务端拉取） */
  preview: oc
    .route({
      method: "GET",
      path: "/rule-data/{id}/preview",
      summary: "预览文件前 50 行",
      description:
        "服务端拉取指定文件内容并返回前 50 行（含完整元数据），客户端须 HTML 转义渲染防存储型 XSS。权限：internal:rule-data:read。副作用：无（只读）。约束：仅返回前 50 行（truncated 标识截断）；他人/不存在 id 统一 404（不泄露存在性）；存储不可达时 RPC 通道返回 code=STORAGE_UNAVAILABLE。",
      successDescription: "预览响应（file 元数据 + lines 行数组 + truncated 截断标识）",
      tags: [RULE_DATA_TAG],
      spec: protectedSpec,
    })
    .input(
      z.object({
        id: z
          .string()
          .min(1)
          .meta({ examples: ["V1StGXR8_Z5jdHi6B-myT"] })
          .describe("文件记录 ID"),
      }),
    )
    .output(
      z.object({
        file: ruleFileAdminSchema.describe("文件元数据"),
        lines: z.array(z.string().describe("单行 JSONL 文本")).describe("前 50 行内容"),
        truncated: z.boolean().describe("是否超过 50 行被截断"),
      }),
    )
    .errors(commonErrors),

  /** US-M3 下载（预签名 URL / local 公开路径） */
  downloadUrl: oc
    .route({
      method: "GET",
      path: "/rule-data/{id}/download-url",
      summary: "获取文件下载 URL",
      description:
        "获取指定文件的下载 URL：s3 驱动为预签名 URL（TTL 300 秒，私有读），local 驱动回退站内公开路径。权限：internal:rule-data:read。副作用：写操作，审计落库（DOWNLOAD，含文件名）。约束：他人/不存在 id 统一 404；签名 URL 含临时凭证，勿写入日志。",
      successDescription: "下载 URL 响应（downloadUrl + expiresAt）",
      tags: [RULE_DATA_TAG],
      spec: protectedSpec,
    })
    .input(
      z.object({
        id: z
          .string()
          .min(1)
          .meta({ examples: ["V1StGXR8_Z5jdHi6B-myT"] })
          .describe("文件记录 ID"),
      }),
    )
    .output(
      z.object({
        downloadUrl: z.string().describe("下载 URL（预签名或站内路径，勿入日志）"),
        expiresAt: z
          .string()
          .meta({ examples: ["2026-01-15T08:35:00Z"] })
          .describe("URL 过期时间（ISO 8601 UTC，TTL 300s）"),
      }),
    )
    .errors(commonErrors),

  /** US-M4 删除（违规处置） */
  remove: oc
    .route({
      method: "DELETE",
      successStatus: 204,
      path: "/rule-data/{id}",
      summary: "删除规则文件（处置）",
      description:
        "删除指定规则文件（存储对象 + 元数据表行），用于违规/异常内容处置。权限：internal:rule-data:manage。副作用：写操作，审计含 operator、归属用户、文件名与处置原因（≤256 字符，可选）。约束：客户端须输入文件名二次确认；对象删除失败时保留表行供重试；他人/不存在 id 统一 404。",
      successDescription: "无响应体（204）",
      tags: [RULE_DATA_TAG],
      spec: protectedSpec,
    })
    .input(
      z.object({
        id: z
          .string()
          .min(1)
          .meta({ examples: ["V1StGXR8_Z5jdHi6B-myT"] })
          .describe("文件记录 ID"),
        reason: z.string().max(256).optional().describe("处置原因（可选，入审计）"),
      }),
    )
    .errors(commonErrors),
};
