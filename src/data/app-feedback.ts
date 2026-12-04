/**
 * App 反馈数据访问层（P3-04：APP API-48）。
 *
 * 纪律：
 * - 幂等键 `(device_id, client_feedback_id)` 唯一索引兜底，重放走读取而非插入；
 * - 正文、邮箱、traceId 只落库，不回写日志与审计明细；
 * - 日限额按「设备 + UTC 自然日」统计（`created_at >= 当日 0 点`）。
 */
import "server-only";
import { and, count, eq, gte } from "drizzle-orm";

import { resolveClient, type DbClient } from "@/data/client";
import { asEnum } from "@/db/rows";
import { appFeedback } from "@/db/schema/app-feedback";
import {
  FEEDBACK_CATEGORIES,
  type FeedbackCategory,
  type FeedbackRequest,
} from "@/lib/contract/feedback";

/** 反馈记录 */
export interface FeedbackRecord {
  /** 反馈标识（`fb_` 前缀） */
  id: string;
  /** 提交设备 */
  deviceId: string;
  /** 归属账号（游客为空） */
  accountId: string | null;
  /** 端侧幂等键 */
  clientFeedbackId: string;
  /** 分类 */
  category: FeedbackCategory;
  /** 正文 */
  content: string;
  /** 联系方式 */
  contactEmail: string | null;
  /** 站内路由 */
  page: string | null;
  /** 是否附带诊断包 */
  includeDiagnostics: boolean;
  /** 关联诊断包 */
  diagnosticBundleId: string | null;
  /** 处理状态 */
  status: string;
  /** 提交时间 */
  createdAt: Date;
}

/** 查询列（避免 `select *` 把正文带进无关路径） */
const feedbackColumns = {
  id: appFeedback.id,
  deviceId: appFeedback.deviceId,
  accountId: appFeedback.accountId,
  clientFeedbackId: appFeedback.clientFeedbackId,
  category: appFeedback.category,
  content: appFeedback.content,
  contactEmail: appFeedback.contactEmail,
  page: appFeedback.page,
  includeDiagnostics: appFeedback.includeDiagnostics,
  diagnosticBundleId: appFeedback.diagnosticBundleId,
  status: appFeedback.status,
  createdAt: appFeedback.createdAt,
} as const;

/** 建反馈入参（服务端注入标识/设备/账号，其余复用归一化请求）。 */
export interface CreateFeedbackInput extends FeedbackRequest {
  /** 反馈标识（`fb_` 前缀） */
  id: string;
  /** 提交设备 */
  deviceId: string;
  /** 归属账号 */
  accountId: string | null;
  /** 事务客户端 */
  client?: DbClient;
}

/**
 * 按幂等键读取反馈（窗口内才命中）。
 *
 * @param input - 设备 + `clientFeedbackId` + 窗口起点
 * @returns 记录或 null
 */
export async function readFeedbackByClientId(input: {
  deviceId: string;
  clientFeedbackId: string;
  since: Date;
  client?: DbClient;
}): Promise<FeedbackRecord | null> {
  const rows = await resolveClient(input.client)
    .select(feedbackColumns)
    .from(appFeedback)
    .where(
      and(
        eq(appFeedback.deviceId, input.deviceId),
        eq(appFeedback.clientFeedbackId, input.clientFeedbackId),
        gte(appFeedback.createdAt, input.since),
      ),
    )
    .limit(1);
  const row = rows[0];
  return row === undefined
    ? null
    : { ...row, category: asEnum(row.category, FEEDBACK_CATEGORIES, "other") };
}

/**
 * 新建反馈（状态恒 `received`）。
 *
 * @param input - 建单入参
 * @returns 新建记录
 */
export async function createFeedback(input: CreateFeedbackInput): Promise<FeedbackRecord> {
  const [row] = await resolveClient(input.client)
    .insert(appFeedback)
    .values({
      id: input.id,
      deviceId: input.deviceId,
      accountId: input.accountId,
      clientFeedbackId: input.clientFeedbackId,
      category: input.category,
      content: input.content,
      contactEmail: input.contactEmail,
      page: input.page,
      includeDiagnostics: input.includeDiagnostics,
      diagnosticBundleId: input.diagnosticBundleId,
      traceId: input.traceId,
      appVersion: input.appVersion,
      os: input.os,
      locale: input.locale,
    })
    .returning(feedbackColumns);
  if (row === undefined) throw new Error("反馈写入未返回行");
  return { ...row, category: asEnum(row.category, FEEDBACK_CATEGORIES, "other") };
}

/**
 * 统计某设备自指定时刻起的反馈数（日限额用）。
 *
 * @param input - 设备 + 窗口起点
 * @returns 条数
 */
export async function countFeedbackSince(input: {
  deviceId: string;
  since: Date;
  client?: DbClient;
}): Promise<number> {
  const [row] = await resolveClient(input.client)
    .select({ value: count() })
    .from(appFeedback)
    .where(and(eq(appFeedback.deviceId, input.deviceId), gte(appFeedback.createdAt, input.since)));
  return row?.value ?? 0;
}
