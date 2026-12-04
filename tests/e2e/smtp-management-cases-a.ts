import { expect } from "bun:test";

import { decryptEmailSecret } from "@/lib/email/crypto";

import { withE2ESql } from "../shared/e2e-db";
import { e2eFetch, readJsonObject, recordOf } from "./helpers";
import {
  PROVIDERS,
  SMTP_PASSWORD,
  type ProviderState,
  authHeaders,
  createProvider,
  listProviders,
  setActiveProvider,
} from "./smtp-management-helpers";

/** 用例上下文（主/备通道由「创建」用例写入，后续用例按序依赖） */
export interface SmtpCaseContext {
  adminCookie: string;
  primary?: ProviderState;
  alternate?: ProviderState;
}
/** 前置：管理端服务列表只含安全字段（无密码密文/明文） */
export async function caseListSafeFields(ctx: SmtpCaseContext): Promise<void> {
  const { adminCookie } = ctx;

  const res = await e2eFetch(PROVIDERS, { headers: authHeaders(adminCookie) });
  expect(res.status).toBe(200);
  const text = await res.text();
  expect(text.includes(SMTP_PASSWORD), "服务列表回显了 SMTP 密码").toBe(false);
  expect(text.includes("passwordEncrypted"), "服务列表泄露密文列").toBe(false);

  const body = JSON.parse(text) as { items?: unknown[] };
  const items = Array.isArray(body.items) ? body.items.map(recordOf) : [];
  for (const item of items) {
    if (!item) continue;
    expect(item).not.toHaveProperty("password");
    expect(item).not.toHaveProperty("passwordEncrypted");
    expect(typeof item.passwordConfigured).toBe("boolean");
  }
}

/** 创建 2 条 SMTP 服务：不同名称/主机、默认不启用、密码已配置 */
export async function caseCreateTwoProviders(ctx: SmtpCaseContext): Promise<void> {
  const { adminCookie } = ctx;

  ctx.primary = await createProvider(adminCookie, "primary");
  ctx.alternate = await createProvider(adminCookie, "alternate");

  expect(ctx.primary!.id).not.toBe(ctx.alternate!.id);
  expect(ctx.primary!.name).not.toBe(ctx.alternate!.name);
  expect(ctx.primary!.host).not.toBe(ctx.alternate!.host);
  // 创建不隐式启用（启用须显式 setActive）
  expect(ctx.primary!.enabled).toBe(false);
  expect(ctx.alternate!.enabled).toBe(false);
  expect(ctx.primary!.passwordConfigured).toBe(true);
  expect(ctx.alternate!.passwordConfigured).toBe(true);

  const providers = await listProviders(adminCookie);
  const names = providers.map((provider) => provider.name);
  expect(names).toContain(ctx.primary!.name);
  expect(names).toContain(ctx.alternate!.name);
}

/** 密码加密落库：密文 ≠ 明文且可解密回原文 */
export async function casePasswordEncrypted(ctx: SmtpCaseContext): Promise<void> {
  const rows = await withE2ESql(
    (sql) => sql<{ id: string; password_encrypted: string }[]>`
      select id, password_encrypted from email_providers
      where id in (${ctx.primary!.id}, ${ctx.alternate!.id})
      order by id
    `,
  );
  expect(rows.length, "两条 SMTP 服务未同时落库").toBe(2);
  for (const row of rows) {
    expect(row.password_encrypted, `服务 ${row.id} 存了明文密码`).not.toBe(SMTP_PASSWORD);
    await expect(
      decryptEmailSecret(row.password_encrypted, `email-provider:${row.id}:password`),
    ).resolves.toBe(SMTP_PASSWORD);
  }
}

/** 兼容入口把主通道接入网关；网关内账号不可删除 */
export async function caseCompatGateway(ctx: SmtpCaseContext): Promise<void> {
  const { adminCookie } = ctx;

  expect(await setActiveProvider(adminCookie, ctx.primary!.id), "接入网关失败").toBe(200);

  const providers = await listProviders(adminCookie);
  const primaryRow = providers.find((provider) => provider.id === ctx.primary!.id);
  const alternateRow = providers.find((provider) => provider.id === ctx.alternate!.id);
  expect(primaryRow?.gatewayPriority, "主通道未接入网关").not.toBeNull();
  expect(alternateRow?.gatewayPriority, "对照通道被意外接入网关").toBeNull();

  const routes = await withE2ESql(
    (sql) =>
      sql<{ provider_id: string }[]>`
        select provider_id from email_gateway_routes where gateway_id = 'default'
      `,
  );
  expect(routes.map((row) => String(row.provider_id))).toContain(ctx.primary!.id);

  // 已接入网关的账号不允许删除（服务端 409 CONFLICT）
  const activeDelete = await e2eFetch(`${PROVIDERS}/${ctx.primary!.id}`, {
    method: "DELETE",
    headers: authHeaders(adminCookie),
  });
  expect(activeDelete.status, "网关内的 SMTP 服务被删除").toBe(409);
  expect((await readJsonObject(activeDelete)).code).toBe("CONFLICT");
}

/** 网关优先级唯一约束：直插重复 priority → 唯一索引拒绝 */
export async function casePriorityUnique(ctx: SmtpCaseContext): Promise<void> {
  let violation: unknown = null;
  try {
    await withE2ESql(
      (sql) => sql`insert into email_gateway_routes
        (id, gateway_id, provider_id, priority, daily_limit, max_retries)
        values ('e2e-dup-priority', 'default', ${ctx.alternate!.id}, 1, 300, 2)`,
    );
  } catch (error) {
    violation = error;
  }
  expect(violation, "数据库接受了重复网关优先级").not.toBeNull();
  const message = String((violation as { message?: string } | null)?.message ?? "");
  expect(message, `唯一索引未拦下重复优先级：${message}`).toContain(
    "email_gateway_routes_gateway_priority_unique",
  );
}
