/**
 * E2E · 短信服务配置与发送（管理端 API + 用户端真实发送）
 *
 * 链路（零 mock，全部走真实 HTTP/DB/运营商）：
 * 1. 管理员经 `/api/rpc/system/sms/providers**` 读取/写入供应商配置（`system.view` /
 *    `system.edit`），密钥只写不读；
 * 2. 建 2 条通道（A 生效 / B 停用对照），「启用 A」后全库仅一条 enabled；
 * 3. 管理员「测试发送」→ 真实短信 #1 到主测试号，返回供应商 requestId；
 * 4. 普通用户 `phone-number/send-otp` → 真实短信 #2，且 `verifications` 落库
 *    （业务发送成功即证明生效通道 = A，被停用的 B 不可能被选中）；
 * 5. 非法配置（B 换错密钥）→ 稳定错误码 + **不泄露密钥**（响应/日志面无明文）；
 * 6. 权限：普通用户/匿名调用管理端点 → 403/401。
 *
 * 门禁：缺少 `E2E_SMS_ACCESS_KEY_ID` / `E2E_SMS_ACCESS_KEY_SECRET` 时整体 skip
 * （密钥只从环境变量读取，绝不写入代码/日志）。真实短信严格 2 条，失败不自动重试。
 *
 * @remarks 数据规则：短信通道建 2 条、只启用 1 条、停用的 B 作为对照保留到断言结束；
 * 结尾经 `DELETE /system/sms/providers/{id}` 端点清理本 run 建的两条（生效中先切换/
 * 停用，服务端强制），并恢复运行前的生效通道（含真实密钥的配置不得留存）。
 */
import { describe, it, expect, beforeAll, afterAll } from "bun:test";

import { decryptSmsSecret, smsSecretContext } from "@/lib/sms/crypto";

import { withE2ESql } from "../shared/e2e-db";
import {
  BASE_URL,
  E2E_RUN_ID,
  adminSignIn,
  deleteE2EUser,
  e2eFetch,
  e2eGate,
  jsonPostOptions,
  provisionUser,
  readJsonObject,
  recordOf,
} from "./helpers";

/** 主绑测试号（仅测试环境常量；本 spec 最多 2 条真实短信） */
const PRIMARY_PHONE = "18228523819";

const ACCESS_KEY_ID = process.env.E2E_SMS_ACCESS_KEY_ID ?? "";
const ACCESS_KEY_SECRET = process.env.E2E_SMS_ACCESS_KEY_SECRET ?? "";
/** 签名/模板为业务标识（非密钥），可用环境变量覆盖 */
const SIGN_NAME = process.env.E2E_SMS_SIGN_NAME ?? "社区守望";
const TEMPLATE_CODE = process.env.E2E_SMS_TEMPLATE_CODE ?? "SMS_232964349";
const SMS_READY = ACCESS_KEY_ID.length > 0 && ACCESS_KEY_SECRET.length > 0;

const E = await e2eGate();
const describeSms = E.ready && SMS_READY ? describe : describe.skip;

if (!SMS_READY) {
  console.warn(
    "⏭️ 短信 E2E 未就绪：缺少 E2E_SMS_ACCESS_KEY_ID / E2E_SMS_ACCESS_KEY_SECRET（密钥从环境注入，禁止写入代码）",
  );
}

/** runId 命名空间（通道名可回溯到本次运行） */
const RUN_LABEL = `e2e-${E2E_RUN_ID}`;

/** 管理端 REST 路径基座（oRPC OpenAPI 通道的契约 path） */
const PROVIDERS = "/api/rpc/system/sms/providers";

interface ProviderState {
  id: string;
  name: string;
  enabled: boolean;
  secretConfigured: boolean;
}

/** 认证头（会话 Cookie；Origin 便于服务端同源判定） */
function authHeaders(cookie: string): Record<string, string> {
  return { origin: process.env.E2E_ORIGIN ?? BASE_URL, cookie };
}

/** 切换生效通道（null 停用全部）→ HTTP 状态码 */
async function setActiveProvider(cookie: string, id: string | null): Promise<number> {
  const res = await e2eFetch(`${PROVIDERS}/active`, {
    ...jsonPostOptions({ id }, cookie),
    method: "PUT",
  });
  return res.status;
}

/** 删除通道（服务端仅允许删除停用行）→ HTTP 状态码 */
async function deleteProvider(cookie: string, id: string): Promise<number> {
  const res = await e2eFetch(`${PROVIDERS}/${id}`, {
    method: "DELETE",
    headers: authHeaders(cookie),
  });
  return res.status;
}

/** 读供应商列表（非对象 → 空列表，后续断言给出可定位失败） */
async function listProviders(cookie: string): Promise<ProviderState[]> {
  const res = await e2eFetch(PROVIDERS, { headers: authHeaders(cookie) });
  expect(res.status, `读取短信供应商列表失败：${res.status}`).toBe(200);
  const body = await readJsonObject(res);
  const items = Array.isArray(body.items) ? body.items : [];
  return items
    .map((item) => recordOf(item))
    .filter((item): item is Record<string, unknown> => item !== null)
    .map((item) => ({
      id: typeof item.id === "string" ? item.id : "",
      name: typeof item.name === "string" ? item.name : "",
      enabled: item.enabled === true,
      secretConfigured: item.secretConfigured === true,
    }));
}

/** 通道写入体（创建/更新同构；secret 留空=保持原密文） */
function providerBody(name: string, secret: string, priority: number) {
  return {
    name,
    endpoint: "dysmsapi.aliyuncs.com",
    method: "POST" as const,
    accessKeyId: ACCESS_KEY_ID,
    secret,
    signName: SIGN_NAME,
    templateCode: TEMPLATE_CODE,
    scenario: "verify" as const,
    priority,
  };
}

/** 创建通道 → DTO */
async function createProvider(cookie: string, name: string, priority: number): Promise<ProviderState> {
  const res = await e2eFetch(PROVIDERS, jsonPostOptions(providerBody(name, ACCESS_KEY_SECRET, priority), cookie));
  const body = await readJsonObject(res);
  const provider = recordOf(body.provider);
  expect([200, 201], `创建短信通道失败：${res.status} ${JSON.stringify(body).slice(0, 200)}`).toContain(res.status);
  const id = typeof provider?.id === "string" ? provider.id : "";
  expect(id, "创建响应缺少 provider.id").not.toBe("");
  return {
    id,
    name: typeof provider?.name === "string" ? provider.name : "",
    enabled: provider?.enabled === true,
    secretConfigured: provider?.secretConfigured === true,
  };
}

/** 通道密钥密文 → 明文（解密失败给出密钥一致性诊断，避免误导为业务缺陷） */
async function decryptProviderSecret(providerId: string, ciphertext: string): Promise<string> {
  try {
    return await decryptSmsSecret(ciphertext, smsSecretContext(providerId));
  } catch (error) {
    throw new Error(
      `通道 ${providerId} 密文无法用测试侧密钥解密（服务端 SMS_CREDENTIALS_KEY 与测试进程 ` +
        `SMS_CREDENTIALS_KEY/EMAIL_CREDENTIALS_KEY 不一致？）：${
          error instanceof Error ? error.message : String(error)
        }`,
      { cause: error },
    );
  }
}

describeSms("E2E 短信服务配置与发送（管理员 + 普通用户）", () => {
  let adminCookie = "";
  let user: { id: string; email: string; cookie: string };
  let providerA: ProviderState;
  let providerB: ProviderState;
  /** 运行前的生效通道 ID（结束经 setActive 端点恢复，避免污染开发环境配置） */
  let priorEnabledId: string | null = null;

  beforeAll(async () => {
    adminCookie = await adminSignIn();
    // 历史 run 可能已把测试号绑到旧 e2e 用户 → 释放（仅 @e2e.test，不触碰真实账号）
    await withE2ESql(
      (sql) =>
        sql`update users set phone_number = null, phone_number_verified = false
          where email like '%@e2e.test' and phone_number = ${PRIMARY_PHONE}`,
    );
    priorEnabledId = await withE2ESql(async (sql) => {
      const rows = await sql<{ id: string }[]>`
        select id from sms_providers where enabled = true limit 1
      `;
      return rows[0]?.id ?? null;
    });
    user = await provisionUser("sms-admin");
  });

  afterAll(async () => {
    if (user?.id) await deleteE2EUser(user.id);
    // 端点清理：先恢复运行前的生效通道（解除唯一索引占用），再删除本 run 建的两条；
    // 只有停用行可删 —— 「先停用/切换，再删除」由服务端强制。
    try {
      await setActiveProvider(adminCookie, priorEnabledId);
    } catch (error) {
      console.warn("⚠️ 恢复生效短信通道失败:", error instanceof Error ? error.message : error);
    }
    for (const id of [providerA?.id, providerB?.id]) {
      if (!id) continue;
      try {
        const status = await deleteProvider(adminCookie, id);
        if (status !== 200 && status !== 404) {
          console.warn(`⚠️ 删除 E2E 短信通道 ${id} 返回 ${status}`);
        }
      } catch (error) {
        console.warn(`⚠️ 删除 E2E 短信通道 ${id} 失败:`, error instanceof Error ? error.message : error); // nosemgrep: javascript.lang.security.audit.unsafe-formatstring.unsafe-formatstring
      }
    }
  });

  it("权限：管理端点仅管理员可达（普通用户 403 / 匿名 401）", async () => {
    const userRes = await e2eFetch(PROVIDERS, { headers: authHeaders(user.cookie) });
    expect(userRes.status, "普通用户可读短信通道配置").toBe(403);
    expect((await readJsonObject(userRes)).code).toBe("FORBIDDEN");

    const anonRes = await e2eFetch(PROVIDERS, {
      headers: { origin: process.env.E2E_ORIGIN ?? BASE_URL },
    });
    expect(anonRes.status, "匿名可读短信通道配置").toBe(401);

    const userCreate = await e2eFetch(
      PROVIDERS,
      jsonPostOptions(providerBody(`${RUN_LABEL}-越权`, "x", 99), user.cookie),
    );
    expect(userCreate.status, "普通用户可写入短信通道配置").toBe(403);
    expect((await readJsonObject(userCreate)).code).toBe("FORBIDDEN");
  });

  it("创建 2 条通道：默认不启用、密钥只写不读（响应无密文/明文）", async () => {
    providerA = await createProvider(adminCookie, `${RUN_LABEL}-短信通道A`, 10);
    providerB = await createProvider(adminCookie, `${RUN_LABEL}-短信通道B`, 20);

    expect(providerA.id).not.toBe(providerB.id);
    // 创建不隐式启用（契约：需显式 setActive）
    expect(providerA.enabled).toBe(false);
    expect(providerB.enabled).toBe(false);
    expect(providerA.secretConfigured).toBe(true);
    expect(providerB.secretConfigured).toBe(true);

    const listRes = await e2eFetch(PROVIDERS, { headers: authHeaders(adminCookie) });
    const text = await listRes.text();
    expect(text.includes(ACCESS_KEY_SECRET), "通道列表回显了 AccessKey Secret").toBe(false);
    expect(text.includes("secretEncrypted"), "通道列表泄露密文字段").toBe(false);
    expect(text.includes("secret_encrypted"), "通道列表泄露密文字段").toBe(false);

    // 详情端点同样只回传「是否已配置」
    const detail = await e2eFetch(`${PROVIDERS}/${providerA.id}`, { headers: authHeaders(adminCookie) });
    expect(detail.status).toBe(200);
    const detailText = await detail.text();
    expect(detailText.includes(ACCESS_KEY_SECRET)).toBe(false);
    const detailBody = JSON.parse(detailText) as { provider?: { secretConfigured?: boolean } };
    expect(detailBody.provider?.secretConfigured).toBe(true);
  });

  it("落库：密钥为 AES 密文且可解密（管理端写入未落明文）", async () => {
    const rows = await withE2ESql(
      (sql) => sql<{ id: string; secret_encrypted: string }[]>`
        select id, secret_encrypted from sms_providers
        where id in (${providerA.id}, ${providerB.id})
        order by id
      `,
    );
    expect(rows.length, "两条通道未同时落库").toBe(2);
    for (const row of rows) {
      expect(row.secret_encrypted, `通道 ${row.id} 存了明文密钥`).not.toBe(ACCESS_KEY_SECRET);
      expect(await decryptProviderSecret(row.id, row.secret_encrypted)).toBe(ACCESS_KEY_SECRET);
    }
  });

  it("启用 A / 停用 B：全库唯一生效通道（对照项保持停用）", async () => {
    const res = await e2eFetch(`${PROVIDERS}/active`, {
      ...jsonPostOptions({ id: providerA.id }, adminCookie),
      method: "PUT",
    });
    expect(res.status, "切换生效通道失败").toBe(200);
    expect((await readJsonObject(res)).ok).toBe(true);

    const list = await listProviders(adminCookie);
    expect(list.find((item) => item.id === providerA.id)?.enabled, "A 未生效").toBe(true);
    expect(list.find((item) => item.id === providerB.id)?.enabled, "对照项 B 被意外启用").toBe(false);

    const enabledRows = await withE2ESql(
      (sql) => sql<{ id: string }[]>`select id from sms_providers where enabled = true`,
    );
    expect(enabledRows.length, "生效通道不唯一").toBe(1);
    expect(enabledRows[0]?.id).toBe(providerA.id);
  });

  it("管理员测试发送：真实短信 #1 被阿里云接受（返回供应商 requestId）", async () => {
    const res = await e2eFetch(
      `${PROVIDERS}/test-send`,
      jsonPostOptions({ providerId: providerA.id, phoneNumber: PRIMARY_PHONE, scenario: "verify" }, adminCookie),
    );
    const body = await readJsonObject(res);
    expect(res.status, `测试短信未被接受：${res.status} ${JSON.stringify(body).slice(0, 200)}`).toBe(200);
    expect(body.ok).toBe(true);
    expect("requestId" in body, "响应缺少供应商 requestId 字段").toBe(true);
    // 阿里云成功响应必带 RequestId；为 null 说明「200 但未真正受理」被吞成成功
    expect(
      typeof body.requestId === "string" && body.requestId.length > 0,
      `阿里云未返回 RequestId（requestId=${JSON.stringify(body.requestId)}），无法证明短信被受理`,
    ).toBe(true);
    // 失败/成功响应都不得回显密钥
    expect(JSON.stringify(body).includes(ACCESS_KEY_SECRET)).toBe(false);
  });

  it("用户端 send-otp：真实短信 #2 且 verifications 落库（证明生效通道 = A）", async () => {
    const res = await e2eFetch(
      "/api/auth/phone-number/send-otp",
      jsonPostOptions({ phoneNumber: PRIMARY_PHONE }, user.cookie),
    );
    expect(res.status, "用户验证码短信发送失败（生效通道不可用）").toBe(200);

    const rows = await withE2ESql(
      (sql) => sql<{ value: string }[]>`
        select value from verifications where identifier = ${`phone-number-otp-${PRIMARY_PHONE}`} order by created_at desc limit 1
      `,
    );
    const value = rows[0]?.value ?? "";
    expect(value, "verifications 未写入验证码（send-otp 未落库）").toMatch(/^\d{6}(:.*)?$/);
  });

  it("非法配置（B 换错密钥）：发送失败给稳定错误码，且不泄露密钥", async () => {
    const wrongSecret = `e2e-wrong-${E2E_RUN_ID}-secret`;
    const patch = await e2eFetch(`${PROVIDERS}/${providerB.id}`, {
      ...jsonPostOptions(providerBody(`${RUN_LABEL}-短信通道B`, wrongSecret, 20), adminCookie),
      method: "PATCH",
    });
    expect(patch.status, "更新错误密钥失败").toBe(200);
    expect(recordOf((await readJsonObject(patch)).provider)?.secretConfigured).toBe(true);

    const send = await e2eFetch(
      `${PROVIDERS}/test-send`,
      jsonPostOptions({ providerId: providerB.id, phoneNumber: PRIMARY_PHONE, scenario: "verify" }, adminCookie),
    );
    const text = await send.text();
    expect(send.status, `错密钥未被阿里云拒绝（${send.status}）：${text.slice(0, 200)}`).toBe(409);
    const body = JSON.parse(text) as { code?: string; message?: string };
    expect(body.code).toBe("CONFLICT");
    // message 只允许稳定错误码（SMS_*），不透传供应商原文/签名/密钥
    expect(body.message ?? "", `错误信息未收敛为稳定码：${body.message}`).toMatch(/^SMS_[A-Z_]+$/);
    expect(text.includes(wrongSecret), "错误响应泄露了错误密钥").toBe(false);
    expect(text.includes(ACCESS_KEY_SECRET), "错误响应泄露了真实密钥").toBe(false);

    // 还原 B 的密钥（对照项恢复为可用配置，仍保持停用）
    const restore = await e2eFetch(`${PROVIDERS}/${providerB.id}`, {
      ...jsonPostOptions(providerBody(`${RUN_LABEL}-短信通道B`, ACCESS_KEY_SECRET, 20), adminCookie),
      method: "PATCH",
    });
    expect(restore.status, "还原通道 B 密钥失败").toBe(200);
    expect(recordOf((await readJsonObject(restore)).provider)?.secretConfigured).toBe(true);

    const rows = await withE2ESql(
      (sql) => sql<{ secret_encrypted: string }[]>`
        select secret_encrypted from sms_providers where id = ${providerB.id}
      `,
    );
    expect(await decryptProviderSecret(providerB.id, rows[0]?.secret_encrypted ?? "")).toBe(ACCESS_KEY_SECRET);
  });

  it("对照断言：A 仍生效、B 仍停用且两条通道都在列表里", async () => {
    const list = await listProviders(adminCookie);
    const a = list.find((item) => item.id === providerA.id);
    const b = list.find((item) => item.id === providerB.id);
    expect(a, "对照断言失败：通道 A 消失").toBeTruthy();
    expect(b, "对照断言失败：通道 B 消失").toBeTruthy();
    expect(a?.enabled).toBe(true);
    expect(b?.enabled).toBe(false);
    expect(b?.secretConfigured).toBe(true);
  });

  it("删除端点：生效中 409 / 不存在 404 / 停用后可删（清理走该端点）", async () => {
    // 生效中的 A 不得删除（UI 禁用 + 服务端兜底）
    const activeDelete = await e2eFetch(`${PROVIDERS}/${providerA.id}`, {
      method: "DELETE",
      headers: authHeaders(adminCookie),
    });
    expect(activeDelete.status, "生效中的通道被删除").toBe(409);
    expect((await readJsonObject(activeDelete)).code).toBe("CONFLICT");

    expect(await deleteProvider(adminCookie, `missing-${E2E_RUN_ID}`), "不存在通道未返回 404").toBe(404);

    // 停用的对照行 B → 可删；重复删除 → 404（幂等面明确）
    expect([200, 204], "停用通道删除失败").toContain(await deleteProvider(adminCookie, providerB.id));
    expect(await deleteProvider(adminCookie, providerB.id)).toBe(404);
    const afterB = await listProviders(adminCookie);
    expect(
      afterB.some((item) => item.id === providerB.id),
      "通道 B 仍在列表",
    ).toBe(false);

    // 停用全部后 A 变为可删（且不影响运行前已恢复的生效通道断言面）
    expect(await setActiveProvider(adminCookie, null)).toBe(200);
    expect([200, 204], "停用后仍无法删除通道 A").toContain(await deleteProvider(adminCookie, providerA.id));
    const afterA = await listProviders(adminCookie);
    expect(
      afterA.some((item) => item.id === providerA.id),
      "通道 A 仍在列表",
    ).toBe(false);
    expect(
      afterA.some((item) => item.id === providerB.id),
      "通道 B 仍在列表",
    ).toBe(false);
  });
});
