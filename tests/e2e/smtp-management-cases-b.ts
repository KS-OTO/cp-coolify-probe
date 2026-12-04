import { expect } from "bun:test";

import {
  SMTP_PASSWORD,
  TEST_RECIPIENT,
  type ProviderState,
  deleteProvider,
  listProviders,
  testSend,
} from "./smtp-management-helpers";

/** 用例上下文（主/备通道由「创建」用例写入，后续用例按序依赖） */
export interface SmtpCaseContext {
  adminCookie: string;
  primary?: ProviderState;
  alternate?: ProviderState;
}
/** 管理员「测试邮件」端点：SMTP 接受真实邮件（收件人=控制的邮箱） */
export async function caseTestSendAccepted(ctx: SmtpCaseContext): Promise<void> {
  const { adminCookie } = ctx;

  const res = await testSend(adminCookie, { providerId: ctx.primary!.id, to: TEST_RECIPIENT });
  const text = await res.text();
  expect(res.status, `测试邮件端点失败（${res.status}）：${text.slice(0, 200)}`).toBe(200);
  const body = JSON.parse(text) as { ok?: boolean; accepted?: boolean; messageId?: unknown };
  expect(body.ok).toBe(true);
  expect(body.accepted).toBe(true);
  expect(
    typeof body.messageId === "string" && body.messageId.length > 0,
    `SMTP 未返回 Message-ID（messageId=${JSON.stringify(body.messageId)}）`,
  ).toBe(true);
  // 成功响应同样不得回显密码/密文
  expect(text.includes(SMTP_PASSWORD), "测试发送响应泄露了密码").toBe(false);
}

/** 未接入网关的账号仍可测试发送（仅自检，不计配额） */
export async function caseTestSendWithoutRoute(ctx: SmtpCaseContext): Promise<void> {
  const { adminCookie } = ctx;

  const res = await testSend(adminCookie, { providerId: ctx.alternate!.id, to: TEST_RECIPIENT });
  const text = await res.text();
  expect(res.status, `未接入网关的账号测试发送失败（${res.status}）：${text.slice(0, 200)}`).toBe(
    200,
  );
  const body = JSON.parse(text) as { ok?: boolean; accepted?: boolean };
  expect(body.ok).toBe(true);
  expect(body.accepted).toBe(true);
}

/** 对照断言：主通道仍在网关内且配置完整，备用通道未接入并保留 */
export async function caseContrastState(ctx: SmtpCaseContext): Promise<void> {
  const { adminCookie } = ctx;

  const providers = await listProviders(adminCookie);
  const primaryRow = providers.find((provider) => provider.id === ctx.primary!.id);
  const alternateRow = providers.find((provider) => provider.id === ctx.alternate!.id);
  expect(primaryRow).toBeTruthy();
  expect(alternateRow).toBeTruthy();
  expect(primaryRow?.gatewayPriority).not.toBeNull();
  expect(primaryRow?.passwordConfigured).toBe(true);
  expect(alternateRow?.gatewayPriority).toBeNull();
  expect(alternateRow?.passwordConfigured).toBe(true);
}

/** 删除端点：网关外的对照行可删、重复删除 404（清理走该端点） */
export async function caseDeleteOutsideGateway(ctx: SmtpCaseContext): Promise<void> {
  const { adminCookie } = ctx;

  expect([200, 204], "网关外的账号删除失败").toContain(
    await deleteProvider(adminCookie, ctx.alternate!.id),
  );
  expect(await deleteProvider(adminCookie, ctx.alternate!.id)).toBe(404);

  const providers = await listProviders(adminCookie);
  expect(
    providers.some((provider) => provider.id === ctx.alternate!.id),
    "对照行仍在列表",
  ).toBe(false);
  // 网关内的主通道仍在（删除端点未误伤）
  expect(
    providers.find((provider) => provider.id === ctx.primary!.id)?.gatewayPriority,
  ).not.toBeNull();
}
