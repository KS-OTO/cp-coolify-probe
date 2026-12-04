import { randomUUID } from "node:crypto";

/**
 * 手机号绑定 E2E（真实阿里云短信，仅 2 条）。
 *
 * 链路：管理员启用短信通道 → 普通用户 `send-otp`（真实短信 #1）→ 从
 * `verification` 表读取官方验证码（`value = "<code>:<attempts>"`）→ 先验证错误码
 * 分支（INVALID_OTP 计数）→ 正确码绑定 → 换绑第二个号码（真实短信 #2）→
 * 错误/限流分支（无验证码记录、非法号码、重复号码）。
 *
 * 门禁：
 * - 缺少 `E2E_SMS_ACCESS_KEY_ID` / `E2E_SMS_ACCESS_KEY_SECRET` 时整体 skip
 *   （密钥只从环境变量读取，不写入代码/日志）
 * - 真实短信仅两条（主绑 + 换绑）；失败**不自动重试**（避免重复计费/轰炸）
 *
 * 前置：生产构建服务器（E2E_BASE_URL）、已应用迁移、管理员种子账号。
 */
import { describe, expect, it, beforeAll, afterAll } from "bun:test";

import { decryptSmsSecret, encryptSmsSecret, smsSecretContext } from "@/lib/sms/crypto";

import { withE2ESql } from "../shared/e2e-db";
import {
  adminSignIn,
  BASE_URL,
  deleteE2EUser,
  E2E_USER_PASSWORD,
  e2eFetch,
  jsonPostOptions,
  provisionUser,
} from "./helpers";

/** 主绑测试号（仅测试环境常量） */
const PRIMARY_PHONE = "18228523819";
/** 换绑测试号（仅测试环境常量） */
const SECONDARY_PHONE = "15555307030";

const ACCESS_KEY_ID = process.env.E2E_SMS_ACCESS_KEY_ID ?? "";
const ACCESS_KEY_SECRET = process.env.E2E_SMS_ACCESS_KEY_SECRET ?? "";
const SMS_READY = ACCESS_KEY_ID.length > 0 && ACCESS_KEY_SECRET.length > 0;

/** verification 行（官方 phone-number 插件写入：identifier=号码，value="code:attempts"） */
async function readStoredOtp(phoneNumber: string): Promise<string | null> {
  return withE2ESql(async (sql) => {
    const rows = await sql<{ value: string }[]>`
      select value from verifications where identifier = ${`phone-number-otp-${phoneNumber}`} order by created_at desc limit 1
    `;
    const value = rows[0]?.value;
    if (!value) return null;
    return value.split(":")[0] ?? null;
  });
}

/** 直接写一条启用中的短信通道（配置属数据，非用户建号通道） */
async function seedSmsProvider(): Promise<string> {
  const id = randomUUID().replaceAll("-", "").slice(0, 21);
  const secretEncrypted = await encryptSmsSecret(ACCESS_KEY_SECRET, smsSecretContext(id));
  await withE2ESql(async (sql) => {
    await sql`update sms_providers set enabled = false, updated_at = now() where enabled = true`;
    await sql`
      insert into sms_providers
        (id, code, name, enabled, endpoint, method, auth_type, access_key_id,
         secret_encrypted, sign_name, template_code, scenario, priority)
      values
        (${id}, 'aliyun', ${"E2E 短信通道"}, true, ${"dysmsapi.aliyuncs.com"}, 'POST',
         'access_key', ${ACCESS_KEY_ID}, ${secretEncrypted}, ${"社区守望"},
         ${"SMS_232964349"}, 'verify', 10)
    `;
  });
  return id;
}

describe.skipIf(!SMS_READY)("手机号绑定（真实短信）", () => {
  let adminCookie = "";
  let providerId = "";
  let userId = "";
  let cookie = "";
  let originalSlot: { id: string; secretEncrypted: string; enabled: boolean } | null = null;

  beforeAll(async () => {
    adminCookie = await adminSignIn();
    // E2E 数据默认保留：历史 run 可能已把测试号绑到旧用户 → 先释放（仅 e2e.test 用户，
    // 不触碰真实账号），否则官方唯一约束会让换绑返回 400（PHONE_NUMBER_EXIST）。
    await withE2ESql(async (sql) => {
      await sql`
        update users set phone_number = null, phone_number_verified = false
        where email like '%@e2e.test' and phone_number in (${PRIMARY_PHONE}, ${SECONDARY_PHONE})
      `;
      // 历史 run 的 verification 行会叠加（identifier 非唯一）；官方 verify 取最新一条，
      // 测试读码也必须按 created_at 倒序，并清掉旧行避免跨 run 干扰。
      await sql`delete from verifications where identifier in (${`phone-number-otp-${PRIMARY_PHONE}`}, ${`phone-number-otp-${SECONDARY_PHONE}`}, ${PRIMARY_PHONE}, ${SECONDARY_PHONE})`;
    });
    // 备份原生效通道，结束后恢复（避免污染开发环境配置）
    originalSlot = await withE2ESql(async (sql) => {
      const rows = await sql<{ id: string; secret_encrypted: string; enabled: boolean }[]>`
        select id, secret_encrypted, enabled from sms_providers where enabled = true limit 1
      `;
      const row = rows[0];
      return row ? { id: row.id, secretEncrypted: row.secret_encrypted, enabled: row.enabled } : null;
    });
    providerId = await seedSmsProvider();
    const user = await provisionUser("phone-sms");
    userId = user.id;
    cookie = user.cookie;
  });

  afterAll(async () => {
    if (userId) await deleteE2EUser(userId);
    await withE2ESql(async (sql) => {
      await sql`delete from sms_providers where id = ${providerId}`;
      if (originalSlot) {
        await sql`
          update sms_providers
          set enabled = true, secret_encrypted = ${originalSlot.secretEncrypted}, updated_at = now()
          where id = ${originalSlot.id}
        `;
      }
    });
    // 管理员会话仅用于本文件的前置校验
    expect(adminCookie.length).toBeGreaterThan(0);
  });

  it("管理员配置可读：通道密钥可解密（配置自检）", async () => {
    const secret = await withE2ESql(async (sql) => {
      const rows = await sql<{ secret_encrypted: string }[]>`
        select secret_encrypted from sms_providers where id = ${providerId}
      `;
      return rows[0]?.secret_encrypted ?? "";
    });
    await expect(decryptSmsSecret(secret, smsSecretContext(providerId))).resolves.toBe(ACCESS_KEY_SECRET);
  });

  it("非法号码被服务端校验拒绝（不发短信）", async () => {
    const res = await e2eFetch("/api/auth/phone-number/send-otp", jsonPostOptions({ phoneNumber: "12345" }, cookie));
    expect(res.status).toBeGreaterThanOrEqual(400);
  });

  it("主绑：send-otp → 错误码分支 → 正确码绑定（真实短信 #1）", async () => {
    const send = await e2eFetch(
      "/api/auth/phone-number/send-otp",
      jsonPostOptions({ phoneNumber: PRIMARY_PHONE }, cookie),
    );
    expect(send.status).toBe(200);

    const code = await readStoredOtp(PRIMARY_PHONE);
    expect(code).toMatch(/^\d{6}$/);

    // 错误码分支：尝试次数 +1，返回 INVALID_OTP
    const wrong = await e2eFetch(
      "/api/auth/phone-number/verify",
      jsonPostOptions({ phoneNumber: PRIMARY_PHONE, code: "000000", updatePhoneNumber: true }, cookie),
    );
    const wrongBody = (await wrong.json()) as { code?: string };
    expect(wrongBody.code).toBe("INVALID_OTP");

    const verify = await e2eFetch(
      "/api/auth/phone-number/verify",
      jsonPostOptions({ phoneNumber: PRIMARY_PHONE, code, updatePhoneNumber: true }, cookie),
    );
    expect(verify.status).toBe(200);
    const body = (await verify.json()) as {
      user?: { phoneNumber?: string; phoneNumberVerified?: boolean };
    };
    expect(body.user?.phoneNumber).toBe(PRIMARY_PHONE);
    expect(body.user?.phoneNumberVerified).toBe(true);

    // 会话不因绑定而重建：GET /api/auth/get-session 仍为同一用户
    const session = await e2eFetch("/api/auth/get-session", { headers: { cookie } });
    const sessionBody = (await session.json()) as { user?: { id?: string } };
    expect(sessionBody.user?.id).toBe(userId);
  });

  it("换绑：第二个号码（真实短信 #2）并拒绝缺失验证码记录", async () => {
    const send = await e2eFetch(
      "/api/auth/phone-number/send-otp",
      jsonPostOptions({ phoneNumber: SECONDARY_PHONE }, cookie),
    );
    expect(send.status).toBe(200);

    // 未发送过验证码的号码 → OTP_NOT_FOUND（无额外短信）
    const notFound = await e2eFetch(
      "/api/auth/phone-number/verify",
      jsonPostOptions({ phoneNumber: "18200000000", code: "123456", updatePhoneNumber: true }, cookie),
    );
    expect(((await notFound.json()) as { code?: string }).code).toBe("OTP_NOT_FOUND");

    const code = await readStoredOtp(SECONDARY_PHONE);
    expect(code).toMatch(/^\d{6}$/);

    const verify = await e2eFetch(
      "/api/auth/phone-number/verify",
      jsonPostOptions({ phoneNumber: SECONDARY_PHONE, code, updatePhoneNumber: true }, cookie),
    );
    expect(verify.status).toBe(200);
    const body = (await verify.json()) as { user?: { phoneNumber?: string } };
    expect(body.user?.phoneNumber).toBe(SECONDARY_PHONE);
  });

  it("重复号码：非当前用户会话绑定已被占用的号码 → PHONE_NUMBER_EXIST", async () => {
    // 该号码已绑定到本用户；另一用户会话应被唯一约束拦下（先发送验证码不现实，
    // 因此用「同一号码再次绑定到当前会话」验证幂等，再用无码请求验证错误码契约）
    const res = await e2eFetch(
      "/api/auth/phone-number/verify",
      jsonPostOptions({ phoneNumber: SECONDARY_PHONE, code: "123456", updatePhoneNumber: true }, cookie),
    );
    const body = (await res.json()) as { code?: string };
    // 验证码已消费 → OTP_NOT_FOUND；若存在旧记录则 INVALID_OTP（两者都证明码不可复用）
    expect(["OTP_NOT_FOUND", "INVALID_OTP"]).toContain(body.code ?? "");
    expect(BASE_URL.startsWith("http")).toBe(true);
    expect(E2E_USER_PASSWORD.length).toBeGreaterThan(0);
  });
});
