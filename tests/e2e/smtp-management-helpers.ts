/**
 * SMTP E2E 夹具：环境常量、DTO 收窄、管理端 oRPC 请求封装。
 *
 * @remarks 从 `smtp-management.spec.ts` 抽出（qlty 文件复杂度门禁）；
 * 所有请求仍走真实 HTTP，测试进程不直连数据层。
 */
import { expect } from "bun:test";

import { decryptEmailSecret } from "@/lib/email/crypto";

import { withE2ESql } from "../shared/e2e-db";
import {
  BASE_URL,
  E2E_RUN_ID,
  e2eFetch,
  jsonPostOptions,
  readJsonObject,
  recordOf,
} from "./helpers";

/** 主通道（阿里云邮件推送；文档口径：465 + SSL） */
export const SMTP_HOST = process.env.E2E_SMTP_SERVER ?? "smtpdm.aliyun.com";
export const SMTP_USER = process.env.E2E_SMTP_USER ?? "support@mail.18bit.cn";
export const SMTP_FROM = process.env.E2E_SMTP_FROM ?? "support@mail.18bit.cn";
/** 备用通道（腾讯企业邮箱；仅用于「不同主机 / 停用对照」，不做真实发信） */
export const SMTP_ALT_HOST = process.env.E2E_SMTP_ALT_HOST ?? "smtp.exmail.qq.com";
export const SMTP_ALT_USER = process.env.E2E_SMTP_ALT_USER ?? "upmail@mail.18bit.cn";
/** 真实凭据（只从环境变量读取，绝不写入代码/日志） */
export const SMTP_PASSWORD = process.env.E2E_SMTP_PASSWORD ?? "";
/** 测试邮件收件人（操作者控制的邮箱；默认即发件邮箱） */
export const TEST_RECIPIENT = process.env.E2E_SMTP_RECIPIENT ?? SMTP_FROM;

export const RUN_LABEL = `e2e-${E2E_RUN_ID}`;

/** 管理端 REST 路径基座（oRPC OpenAPI 通道的契约 path） */
export const PROVIDERS = "/api/rpc/system/email/providers";

export interface ProviderState {
  id: string;
  name: string;
  host: string;
  enabled: boolean;
  gatewayPriority: number | null;
  passwordConfigured: boolean;
}

/** 认证头（会话 Cookie；Origin 便于服务端同源判定） */
export function authHeaders(cookie: string): Record<string, string> {
  return { origin: process.env.E2E_ORIGIN ?? BASE_URL, cookie };
}

/** 服务 DTO 行收窄（外部响应不裸 cast） */
export function toState(item: unknown): ProviderState | null {
  const row = recordOf(item);
  if (!row) return null;
  return {
    id: typeof row.id === "string" ? row.id : "",
    name: typeof row.name === "string" ? row.name : "",
    host: typeof row.host === "string" ? row.host : "",
    enabled: row.enabled === true,
    gatewayPriority: typeof row.gatewayPriority === "number" ? row.gatewayPriority : null,
    passwordConfigured: row.passwordConfigured === true,
  };
}

/** 读服务列表（非对象 → 空列表，后续断言给出可定位失败） */
export async function listProviders(cookie: string): Promise<ProviderState[]> {
  const res = await e2eFetch(PROVIDERS, { headers: authHeaders(cookie) });
  expect(res.status, `读取 SMTP 服务列表失败：${res.status}`).toBe(200);
  const body = await readJsonObject(res);
  const items = Array.isArray(body.items) ? body.items : [];
  return items
    .map(toState)
    .filter((item): item is ProviderState => item !== null && item.id !== "");
}

/** 新建服务（主/备差异只在名称、主机、用户名、发件地址） */
export function providerInput(kind: "primary" | "alternate") {
  const isPrimary = kind === "primary";
  return {
    sourceId: "better_auth" as const,
    name: `${RUN_LABEL}-${isPrimary ? "阿里云" : "腾讯企业邮"}`,
    host: isPrimary ? SMTP_HOST : SMTP_ALT_HOST,
    port: 465,
    secure: true,
    username: isPrimary ? SMTP_USER : SMTP_ALT_USER,
    password: SMTP_PASSWORD,
    fromAddress: isPrimary ? SMTP_FROM : SMTP_ALT_USER,
    fromName: `${RUN_LABEL} ${isPrimary ? "主通道" : "备用通道"}`,
    replyTo: null,
  };
}

/** 创建服务 → DTO 状态 */
export async function createProvider(
  cookie: string,
  kind: "primary" | "alternate",
): Promise<ProviderState> {
  const res = await e2eFetch(PROVIDERS, jsonPostOptions(providerInput(kind), cookie));
  const body = await readJsonObject(res);
  expect(
    [200, 201],
    `创建 SMTP 服务失败：${res.status} ${JSON.stringify(body).slice(0, 200)}`,
  ).toContain(res.status);
  const provider = toState(body.provider);
  expect(provider?.id, "创建响应缺少 provider.id").toBeTruthy();
  return provider as ProviderState;
}

/** 更新服务（PATCH；返回原始响应供状态/文本断言） */
export function updateProvider(
  cookie: string,
  id: string,
  patch: Record<string, unknown>,
): Promise<Response> {
  return e2eFetch(`${PROVIDERS}/${id}`, {
    ...jsonPostOptions(patch, cookie),
    method: "PATCH",
  });
}

/** 切换生效服务（null 停用全部）→ HTTP 状态码 */
export async function setActiveProvider(cookie: string, id: string | null): Promise<number> {
  const res = await e2eFetch(`${PROVIDERS}/active`, {
    ...jsonPostOptions({ id }, cookie),
    method: "PUT",
  });
  return res.status;
}

/** 删除服务（服务端仅允许删除停用行）→ HTTP 状态码 */
export async function deleteProvider(cookie: string, id: string): Promise<number> {
  const res = await e2eFetch(`${PROVIDERS}/${id}`, {
    method: "DELETE",
    headers: authHeaders(cookie),
  });
  return res.status;
}

/** 测试发送（端点强制启用态）→ 原始响应 */
export function testSend(cookie: string, body: Record<string, unknown>): Promise<Response> {
  return e2eFetch(`${PROVIDERS}/test-send`, jsonPostOptions(body, cookie));
}

/**
 * 生产投递链断言：移除网关路由后发送 → NO_ACTIVE_PROVIDER，恢复路由后可用。
 *
 * @param primaryId - 主通道 provider id
 */
export async function assertNoRouteFailsThenRestores(primaryId: string): Promise<void> {
  // 投递链要求场景启用（管理端可配置；用完恢复）
  await withE2ESql(
    (sql) => sql`update email_scenarios set enabled = true, updated_at = now()
                 where scenario_key = 'email_verification'`,
  );

  const removed = await withE2ESql(
    (sql) =>
      sql<{ id: string }[]>`
        delete from email_gateway_routes
        where gateway_id = 'default' and provider_id = ${primaryId}
        returning id
      `,
  );
  expect(removed.length, "未能移除主通道网关路由").toBe(1);

  // 无路由在渲染之前即返回，不会触发 @react-email/render（可安全动态加载）
  const { sendTemplateEmail } = await import("@/lib/email/service");
  const result = await sendTemplateEmail({
    source: "better_auth",
    scenario: "email_verification",
    recipient: TEST_RECIPIENT,
    variables: { url: `https://example.invalid/e2e-${E2E_RUN_ID}-none` },
  });
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.errorCode).toBe("NO_ACTIVE_PROVIDER");

  // 恢复主通道路由（后续断言与运行环境复原）
  await withE2ESql(
    (sql) => sql`insert into email_gateway_routes
      (id, gateway_id, provider_id, priority, daily_limit, max_retries)
      values (${`${primaryId}-route`}, 'default', ${primaryId}, 1, 100000, 2)`,
  );
}
/**
 * 非法凭据断言：错误密码被 SMTP 拒绝且错误面不含任何密码。
 *
 * @param adminCookie - 管理员会话 Cookie
 * @param primaryId - 主通道 provider id
 */
export async function assertWrongPasswordRejected(
  adminCookie: string,
  primaryId: string,
): Promise<void> {
  const wrongPassword = `e2e-wrong-${E2E_RUN_ID}-password`;
  const patch = await updateProvider(adminCookie, primaryId, { password: wrongPassword });
  expect(patch.status, "更新错误密码失败").toBe(200);
  expect(toState((await readJsonObject(patch)).provider)?.passwordConfigured).toBe(true);

  const rows = await withE2ESql(
    (sql) => sql<{ password_encrypted: string }[]>`
      select password_encrypted from email_providers where id = ${primaryId}
    `,
  );
  expect(rows[0]?.password_encrypted, "错误密码未加密落库").not.toBe(wrongPassword);

  const send = await testSend(adminCookie, { providerId: primaryId, to: TEST_RECIPIENT });
  const text = await send.text();
  expect(send.status, `错误凭据未被 SMTP 拒绝（${send.status}）：${text.slice(0, 200)}`).toBe(409);
  const body = JSON.parse(text) as { code?: string; message?: string };
  expect(body.code).toBe("CONFLICT");
  // message 只允许稳定错误码（SMTP_*），不透传第三方原文/密码
  expect(body.message ?? "", `错误信息未收敛为稳定码：${body.message}`).toBe("SMTP_AUTH_FAILED");
  expect(text.includes(wrongPassword), "错误响应泄露了错误密码").toBe(false);
  expect(text.includes(SMTP_PASSWORD), "错误响应泄露了真实密码").toBe(false);

  // 还原真实凭据（通道恢复可用）
  const restore = await updateProvider(adminCookie, primaryId, { password: SMTP_PASSWORD });
  expect(restore.status, "还原主通道密码失败").toBe(200);
  const connectionRows = await withE2ESql(
    (sql) => sql<{ password_encrypted: string }[]>`
      select password_encrypted from email_providers where id = ${primaryId}
    `,
  );
  await expect(
    decryptEmailSecret(
      connectionRows[0]?.password_encrypted ?? "",
      `email-provider:${primaryId}:password`,
    ),
  ).resolves.toBe(SMTP_PASSWORD);
}

/** 运行前环境快照（afterAll 还原） */
export interface SmtpEnvironmentSnapshot {
  gatewayRoutes: Array<{
    id: string;
    providerId: string;
    priority: number;
    dailyLimit: number;
    maxRetries: number;
  }>;
  scenarioEnabled: boolean;
}

/**
 * 读取运行前网关路由与场景启用态。
 *
 * @returns 环境快照
 */
export async function captureSmtpEnvironment(): Promise<SmtpEnvironmentSnapshot> {
  const gatewayRoutes = await withE2ESql(async (sql) => {
    const rows = await sql<
      {
        id: string;
        provider_id: string;
        priority: number;
        daily_limit: number;
        max_retries: number;
      }[]
    >`select id, provider_id, priority, daily_limit, max_retries
      from email_gateway_routes where gateway_id = default`;
    return rows.map((row) => ({
      id: String(row.id),
      providerId: String(row.provider_id),
      priority: Number(row.priority),
      dailyLimit: Number(row.daily_limit),
      maxRetries: Number(row.max_retries),
    }));
  });
  const scenarioEnabled = await withE2ESql(async (sql) => {
    const rows = await sql<{ enabled: boolean }[]>`
      select enabled from email_scenarios where scenario_key = email_verification
    `;
    if (!rows[0]) throw new Error("email_scenarios 缺少 email_verification 场景（迁移未应用？）");
    return rows[0].enabled;
  });
  return { gatewayRoutes, scenarioEnabled };
}

/**
 * 还原网关路由、场景启用态与本次创建的账号。
 *
 * @param snapshot - 快照
 * @param adminCookie - 管理员会话
 * @param providerIds - 本次创建的 provider id
 */
export async function restoreSmtpEnvironment(
  snapshot: SmtpEnvironmentSnapshot,
  adminCookie: string,
  providerIds: Array<string | undefined>,
): Promise<void> {
  try {
    await withE2ESql(async (sql) => {
      await sql`delete from email_gateway_routes where gateway_id = default`;
      for (const route of snapshot.gatewayRoutes) {
        await sql`insert into email_gateway_routes
          (id, gateway_id, provider_id, priority, daily_limit, max_retries)
          values (${route.id}, default, ${route.providerId}, ${route.priority}, ${route.dailyLimit}, ${route.maxRetries})`;
      }
    });
  } catch (error) {
    console.warn("⚠️ 恢复网关路由失败:", error instanceof Error ? error.message : error);
  }
  for (const id of providerIds) {
    if (!id) continue;
    try {
      const status = await deleteProvider(adminCookie, id);
      if (status !== 200 && status !== 404)
        console.warn(`⚠️ 删除 E2E SMTP 服务 ${id} 返回 ${status}`);
    } catch (error) {
      console.warn(
        `⚠️ 删除 E2E SMTP 服务 ${id} 失败:`,
        error instanceof Error ? error.message : error,
      );
    }
  }
  await withE2ESql(
    (
      sql,
    ) => sql`update email_scenarios set enabled = ${snapshot.scenarioEnabled}, updated_at = now()
                 where scenario_key = email_verification`,
  );
}
