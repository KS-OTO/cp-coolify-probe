"use server";

/**
 * 短信供应商管理 Server Actions（admin/system/sms 页面薄壳）。
 *
 * 业务逻辑单源于 `src/server/procedures/sms.ts`：鉴权、权限（`system.view` /
 * `system.edit`）、密钥加密、写审计全部由 procedure 接管；本文件只做：
 *
 * - 表单级 zod 校验与形状归一（空串 → 缺省，secret 留空 → 保持现有密钥）
 * - `ORPCError → ActionResult` 单点映射（`toActionResult`）
 *
 * @remarks 密钥为只写字段：入参缺省时不下发 `secret` 键，procedure 据此保留旧密文。
 */
import { z } from "zod";

import { smsMethodValues, smsScenarioValues } from "@/db/schema/sms-providers";
import { serverClient } from "@/lib/api/orpc.server";

import { toActionResult, type ActionResult } from "./action-result";

/** 端点主机名校验（发送侧强制 https，输入不接受协议/路径） */
const EndpointSchema = z
  .string()
  .trim()
  .min(1)
  .max(253)
  .regex(/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?$/i, "端点必须是主机名");

/** 表单形状（页面状态 ↔ Action 入参） */
const SmsProviderFormSchema = z.object({
  id: z.string().trim().max(64).optional(),
  name: z.string().trim().min(1).max(100),
  endpoint: EndpointSchema.default("dysmsapi.aliyuncs.com"),
  method: z.enum(smsMethodValues).default("POST"),
  accessKeyId: z.string().trim().min(1).max(128),
  /** 只写：留空 = 保持现有密钥（新建时 procedure 契约要求必填，前端据此提示） */
  secret: z.string().trim().max(512).default(""),
  signName: z.string().trim().min(1).max(100),
  templateCode: z.string().trim().min(1).max(100),
  scenario: z.enum(smsScenarioValues).default("verify"),
  priority: z.coerce.number().int().min(0).max(10_000).default(100),
});

/** 页面表单类型 */

/** 生效通道入参 */
const ActiveSchema = z.object({
  id: z.string().trim().min(1).nullable(),
});

/** 删除入参（仅允许已停用通道） */
const DeleteSchema = z.object({
  id: z.string().trim().min(1),
});

/** 测试发送入参 */
const TestSendSchema = z.object({
  providerId: z.string().trim().min(1),
  phoneNumber: z.string().trim().min(8).max(20),
  scenario: z.enum(smsScenarioValues).default("verify"),
});

/**
 * 读取全部短信通道。
 *
 * @returns 成功返回列表（无密钥），失败返回错误 ActionResult
 */
export async function adminListSmsProviders(): Promise<ActionResult> {
  try {
    const result = await serverClient.sms.list();
    return { ok: true, data: result.items };
  } catch (e) {
    return toActionResult(e, "查询失败");
  }
}

/**
 * 新建或更新短信通道（有 id 走 update，无 id 走 create）。
 *
 * @param input - 表单输入（页面原始对象）
 * @returns 成功返回供应商 DTO，失败返回错误 ActionResult
 */
export async function adminSaveSmsProvider(input: unknown): Promise<ActionResult> {
  const parsed = SmsProviderFormSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: { code: "VALIDATION_ERROR", message: "参数无效" } };
  }
  const { id, secret, ...fields } = parsed.data;
  try {
    if (id) {
      const result = await serverClient.sms.update({
        id,
        ...fields,
        ...(secret ? { secret } : {}),
      });
      return { ok: true, data: result.provider };
    }
    if (!secret) {
      return { ok: false, error: { code: "VALIDATION_ERROR", message: "新建通道必须填写密钥" } };
    }
    const result = await serverClient.sms.create({ ...fields, secret });
    return { ok: true, data: result.provider };
  } catch (e) {
    return toActionResult(e, "保存失败");
  }
}

/**
 * 切换生效通道（null 停用全部）。
 *
 * @param input - `{ id: string | null }`
 * @returns 成功返回 `{ ok: true }`
 */
export async function adminSetActiveSmsProvider(input: unknown): Promise<ActionResult> {
  const parsed = ActiveSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: { code: "VALIDATION_ERROR", message: "参数无效" } };
  }
  try {
    const result = await serverClient.sms.setActive({ id: parsed.data.id });
    return { ok: true, data: result };
  } catch (e) {
    return toActionResult(e, "切换失败");
  }
}

/**
 * 测试发送（真实短信；不落 verification 表）。
 *
 * @param input - `{ providerId, phoneNumber, scenario }`
 * @returns 成功返回供应商请求 ID
 */
export async function adminTestSendSms(input: unknown): Promise<ActionResult> {
  const parsed = TestSendSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: { code: "VALIDATION_ERROR", message: "参数无效" } };
  }
  try {
    const result = await serverClient.sms.testSend(parsed.data);
    return { ok: true, data: result };
  } catch (e) {
    return toActionResult(e, "发送失败");
  }
}

/**
 * 删除已停用的短信通道。
 *
 * @param input - `{ id: string }`
 * @returns 成功返回 `{ ok: true }`；生效中的通道由 procedure 返回 CONFLICT
 */
export async function adminDeleteSmsProvider(input: unknown): Promise<ActionResult> {
  const parsed = DeleteSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: { code: "VALIDATION_ERROR", message: "参数无效" } };
  }
  try {
    const result = await serverClient.sms.delete({ id: parsed.data.id });
    return { ok: true, data: result };
  } catch (e) {
    return toActionResult(e, "删除失败");
  }
}
