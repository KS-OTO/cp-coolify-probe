/**
 * SMTP 邮件服务 E2E（真实 REST + 真实 SMTP 发信）。
 *
 * @remarks 用例体已抽到 `smtp-management-cases-a/b.ts`（qlty 文件复杂度门禁）；
 * 本文件只负责环境守卫、夹具快照/还原与用例编排。
 */
import { afterAll, beforeAll, describe, it } from "bun:test";

import { e2eDatabaseUrl } from "../shared/e2e-env";
import { adminSignIn, e2eGate } from "./helpers";
import {
  caseCompatGateway,
  caseCreateTwoProviders,
  caseListSafeFields,
  casePasswordEncrypted,
  casePriorityUnique,
  type SmtpCaseContext,
} from "./smtp-management-cases-a";
import {
  caseContrastState,
  caseDeleteOutsideGateway,
  caseTestSendAccepted,
  caseTestSendWithoutRoute,
} from "./smtp-management-cases-b";
import {
  SMTP_PASSWORD,
  type SmtpEnvironmentSnapshot,
  captureSmtpEnvironment,
  restoreSmtpEnvironment,
  assertNoRouteFailsThenRestores,
  assertWrongPasswordRejected,
} from "./smtp-management-helpers";

const E = await e2eGate();

/**
 * 测试进程与服务器进程必须指向同一个库（原始 SQL 断言走 E2E_DATABASE_URL）；
 * 两者不一致时断言会看错库，必须显式拒绝（不静默）。
 */
function databaseMismatch(): string | null {
  const primary = process.env.DATABASE_URL ?? "";
  const e2e = e2eDatabaseUrl();
  try {
    const a = new URL(primary);
    const b = new URL(e2e);
    if (a.host !== b.host || a.pathname !== b.pathname) {
      return `DATABASE_URL(${a.host}${a.pathname}) 与 E2E_DATABASE_URL(${b.host}${b.pathname}) 不是同一个库`;
    }
    return null;
  } catch {
    return "DATABASE_URL / E2E_DATABASE_URL 无法解析";
  }
}

const DB_MISMATCH = databaseMismatch();
const SMTP_READY = SMTP_PASSWORD.length > 0 && DB_MISMATCH === null;

if (!SMTP_READY) {
  console.warn(`⏭️ SMTP E2E 未就绪：${SMTP_PASSWORD.length === 0 ? "E2E_SMTP_PASSWORD 缺失" : String(DB_MISMATCH)}`);
}

const describeSmtp = E.ready && SMTP_READY ? describe : describe.skip;

describeSmtp("E2E SMTP 邮件服务配置与真实发信", () => {
  const ctx: SmtpCaseContext = { adminCookie: "" };
  /** 运行前环境快照（未读取成功则不做任何环境改写） */
  let snapshot: SmtpEnvironmentSnapshot | null = null;

  beforeAll(async () => {
    ctx.adminCookie = await adminSignIn();
    snapshot = await captureSmtpEnvironment();
  });

  afterAll(async () => {
    if (!snapshot) return;
    await restoreSmtpEnvironment(snapshot, ctx.adminCookie, [ctx.primary?.id, ctx.alternate?.id]);
  });

  it("前置：管理端服务列表只含安全字段（无密码密文/明文）", async () => {
    await caseListSafeFields(ctx);
  });

  it("创建 2 条 SMTP 服务：不同名称/主机、默认不启用、密码已配置", async () => {
    await caseCreateTwoProviders(ctx);
  });

  it("密码加密落库：密文 ≠ 明文且可解密回原文", async () => {
    await casePasswordEncrypted(ctx);
  });

  it("兼容入口把主通道接入网关；网关内账号不可删除", async () => {
    await caseCompatGateway(ctx);
  });

  it("网关优先级唯一约束：直插重复 priority → 唯一索引拒绝", async () => {
    await casePriorityUnique(ctx);
  });

  it("管理员「测试邮件」端点：SMTP 接受真实邮件（收件人=控制的邮箱）", async () => {
    await caseTestSendAccepted(ctx);
  });

  it("未接入网关的账号仍可测试发送（仅自检，不计配额）", async () => {
    await caseTestSendWithoutRoute(ctx);
  });

  it("生产投递链：无网关路由 → NO_ACTIVE_PROVIDER；恢复后正常投递", async () => {
    await assertNoRouteFailsThenRestores(ctx.primary!.id);
  });

  it("非法凭据：密码错误 → 409 + SMTP_AUTH_FAILED，错误面不含密码", async () => {
    await assertWrongPasswordRejected(ctx.adminCookie, ctx.primary!.id);
  });

  it("对照断言：主通道仍在网关内且配置完整，备用通道未接入并保留", async () => {
    await caseContrastState(ctx);
  });

  it("删除端点：网关外的对照行可删、重复删除 404（清理走该端点）", async () => {
    await caseDeleteOutsideGateway(ctx);
  });
});
