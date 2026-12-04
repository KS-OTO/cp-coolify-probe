"use server";

import { z } from "zod";

import { nanoid } from "nanoid";

import { recordStorageBackendTestResult } from "@/data/storage-backends";
import { requireSensitiveAdmin } from "@/lib/auth/admin-action-guard";
import { createStorageDriverFromBackend } from "@/lib/storage/driver-factory";

import type { ActionResult } from "./action-result";
import {
  auditStorage,
  backendInputSchema,
  probeStorageRoundTrip,
  resolveTestConfig,
  toTestMessage,
} from "./storage-settings-support";

/** 测试连接入参（草稿无需 id；已保存桶 secret 留空则用库内密钥） */
const testInputSchema = backendInputSchema.extend({
  id: z.string().trim().min(1).max(64).optional(),
});

/**
 * 测试对象存储连接（写/预签名读/公开读/删除）。
 *
 * @param input - 后端配置（草稿或已保存 id）
 * @returns 成功/失败与脱敏消息
 */
export async function adminTestStorageBackend(
  input: unknown,
): Promise<ActionResult<{ status: "success"; message: string }>> {
  const parsed = testInputSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: { code: "VALIDATION_ERROR", message: "存储配置无效" } };
  }
  const guard = await requireSensitiveAdmin();
  if (!guard.ok) return guard;

  // 对象键必须 ≥3 段（keys.ts allowlist）；2 段会被 assertSafeObjectKey 拒绝
  const key = `__healthcheck__/${nanoid(12)}/probe.txt`;
  let status: "success" | "failure" = "failure";
  let message = "";
  let driver: ReturnType<typeof createStorageDriverFromBackend> | null = null;
  try {
    const config = await resolveTestConfig(parsed.data);
    driver = createStorageDriverFromBackend(config);
    await probeStorageRoundTrip(driver, key, config.publicRead);
    status = "success";
    message = "连接成功";
  } catch (error) {
    message = toTestMessage(error);
  } finally {
    // 失败时再尽力清理；成功路径已在上面显式删除
    if (driver && status !== "success") {
      await driver.deleteObject(key).catch(() => undefined);
    }
  }
  if (parsed.data.id) {
    await recordStorageBackendTestResult(parsed.data.id, status, message).catch(() => undefined);
  }
  await auditStorage("test", parsed.data.id ?? "draft", "测试对象存储连接", { status });
  if (status !== "success") {
    return { ok: false, error: { code: "STORAGE_UNAVAILABLE", message } };
  }
  return { ok: true, data: { status, message } };
}
