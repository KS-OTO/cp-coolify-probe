import { createHmac } from "node:crypto";

/**
 * E2E 设备授权链（RFC 8628 · 官方 deviceAuthorization 插件）
 *
 * 覆盖 04-qa 设备授权验收面：
 * - 设备侧 POST `/device/code` 领取 device_code/user_code，`verification_uri`
 *   指向站内审批页（`/{DEFAULT_LOCALE}/auth/device`），complete 链接带 user_code；
 * - 登录用户 GET `/device` 认领（绑定 userId）并回读 client_id/scope/status；
 * - POST `/device/approve` → 设备端 POST `/device/token` 换取会话 token，
 *   并用该 token 的签名 cookie 调受保护端点 `/get-session`；
 * - deny 分支 → token 端点返回 `access_denied`；
 * - 过期分支（DB 置 expires_at 为过去）→ GET/approve 均返回 `expired_token`；
 * - DB 断言 `device_code.status` / `user_id` 与审批结果一致。
 *
 * Token 使用方式：`/device/token` 返回的 access_token 即 better-auth 会话 token；
 * 本仓库未启用 bearer 插件，故按服务端同款 HMAC-SHA256 签名拼装 session cookie
 * 调受保护端点（与浏览器登录后的 cookie 同构）。
 */
import { describe, it, expect, beforeAll, afterAll } from "bun:test";

import { withE2ESql } from "../shared/e2e-db";
import {
  E2E_RUN_ID,
  deleteE2EUser,
  e2eFetch,
  e2eGate,
  jsonPostOptions,
  provisionUser,
  readJsonObject,
  recordOf,
} from "./helpers";

const E = await e2eGate();
const describeE2E = E.ready ? describe : describe.skip;

/** `/device/token` 官方 grant_type */
const DEVICE_GRANT_TYPE = "urn:ietf:params:oauth:grant-type:device_code";

type DeviceFixture = {
  userId: string;
  email: string;
  cookie: string;
};

type DeviceCodePayload = {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  verificationUriComplete: string;
  expiresIn: number;
  interval: number;
};

const fixture: DeviceFixture = { userId: "", email: "", cookie: "" };
/** 本轮创建的 device_code（afterAll 精确清理，避免污染设备码表） */
const createdCodes = new Set<string>();

const CLIENT_APPROVE = `e2e-device-${E2E_RUN_ID}-approve`;
const CLIENT_DENY = `e2e-device-${E2E_RUN_ID}-deny`;
const CLIENT_EXPIRED = `e2e-device-${E2E_RUN_ID}-expired`;

/** 设备侧申请授权码 */
async function requestDeviceCode(clientId: string): Promise<DeviceCodePayload> {
  const res = await e2eFetch(
    "/api/auth/device/code",
    jsonPostOptions({ client_id: clientId, scope: "openid profile" }),
  );
  expect(res.status, `device/code 状态异常: ${res.status}`).toBe(200);
  const body = await readJsonObject(res);
  const payload: DeviceCodePayload = {
    deviceCode: typeof body.device_code === "string" ? body.device_code : "",
    userCode: typeof body.user_code === "string" ? body.user_code : "",
    verificationUri: typeof body.verification_uri === "string" ? body.verification_uri : "",
    verificationUriComplete: typeof body.verification_uri_complete === "string" ? body.verification_uri_complete : "",
    expiresIn: typeof body.expires_in === "number" ? body.expires_in : 0,
    interval: typeof body.interval === "number" ? body.interval : 0,
  };
  createdCodes.add(payload.deviceCode);
  return payload;
}

/** 登录用户 GET /device 认领并回读状态 */
function claimDeviceCode(userCode: string): Promise<Response> {
  return e2eFetch(`/api/auth/device?user_code=${encodeURIComponent(userCode)}`, {
    headers: { cookie: fixture.cookie },
  });
}

/** 设备端轮询换取 token */
function requestDeviceToken(deviceCode: string, clientId: string): Promise<Response> {
  return e2eFetch(
    "/api/auth/device/token",
    jsonPostOptions({
      grant_type: DEVICE_GRANT_TYPE,
      device_code: deviceCode,
      client_id: clientId,
    }),
  );
}

/** 读取服务端错误码（RFC 8628 error 字段） */
async function readErrorCode(res: Response): Promise<string> {
  const body = await readJsonObject(res);
  return typeof body.error === "string" ? body.error : "";
}

/** 读取 device_code 行（DB 权威断言） */
async function readDeviceRow(deviceCodeValue: string) {
  return await withE2ESql(async (sql) => {
    const rows = await sql`
      select status, user_id, client_id, scope, expires_at
      from device_code
      where device_code = ${deviceCodeValue}
      limit 1
    `;
    return rows[0] ?? null;
  });
}

/**
 * 按服务端同款算法为会话 token 生成签名 cookie 值。
 *
 * better-auth 的 session cookie = `token.signature`（HMAC-SHA256 / base64，
 * 整体 URI 编码）；`/device/token` 只返回裸 token，故此处补齐签名。
 */
function signedSessionCookie(token: string, secret: string): string {
  const signature = createHmac("sha256", secret).update(token).digest("base64");
  return encodeURIComponent(`${token}.${signature}`);
}

describeE2E("设备授权（deviceAuthorization）端到端链", () => {
  beforeAll(async () => {
    const created = await provisionUser("device");
    fixture.userId = created.id;
    fixture.email = created.email;
    fixture.cookie = created.cookie;
    expect(fixture.cookie).toContain("better-auth.session_token");
  });

  afterAll(async () => {
    for (const code of createdCodes) {
      await withE2ESql((sql) => sql`delete from device_code where device_code = ${code}`).catch(() => undefined);
    }
    if (fixture.userId) await deleteE2EUser(fixture.userId).catch(() => undefined);
  });

  it("approve 链：发码 → 认领 → 批准 → token → 受保护端点", async () => {
    const device = await requestDeviceCode(CLIENT_APPROVE);
    expect(device.deviceCode).not.toBe("");
    expect(device.userCode).toHaveLength(8);
    expect(device.expiresIn).toBe(1800);
    expect(device.interval).toBe(5);
    // verification_uri 必须指向站内审批页（无 locale 回退 / 相对 /device）
    expect(device.verificationUri.endsWith("/zh-CN/auth/device")).toBe(true);
    expect(device.verificationUriComplete).toContain(`user_code=${device.userCode}`);

    // 未登录 GET 也能查状态，但不返回 client_id/scope（只对认领者可见）
    const anonymous = await e2eFetch(`/api/auth/device?user_code=${encodeURIComponent(device.userCode)}`);
    expect(anonymous.status).toBe(200);
    const anonymousBody = await readJsonObject(anonymous);
    expect(anonymousBody.status).toBe("pending");
    expect(anonymousBody.client_id).toBeUndefined();

    const claim = await claimDeviceCode(device.userCode);
    expect(claim.status).toBe(200);
    const claimBody = await readJsonObject(claim);
    expect(claimBody.status).toBe("pending");
    expect(claimBody.client_id).toBe(CLIENT_APPROVE);
    expect(claimBody.scope).toBe("openid profile");

    const approve = await e2eFetch(
      "/api/auth/device/approve",
      jsonPostOptions({ userCode: device.userCode }, fixture.cookie),
    );
    expect(approve.status).toBe(200);
    expect((await readJsonObject(approve)).success).toBe(true);

    const row = await readDeviceRow(device.deviceCode);
    expect(row?.status).toBe("approved");
    expect(row?.user_id).toBe(fixture.userId);
    expect(row?.client_id).toBe(CLIENT_APPROVE);

    const tokenRes = await requestDeviceToken(device.deviceCode, CLIENT_APPROVE);
    expect(tokenRes.status, `device/token 状态: ${tokenRes.status}`).toBe(200);
    const tokenBody = await readJsonObject(tokenRes);
    const accessToken = typeof tokenBody.access_token === "string" ? tokenBody.access_token : "";
    expect(accessToken).not.toBe("");
    expect(tokenBody.token_type).toBe("Bearer");
    expect(tokenBody.scope).toBe("openid profile");

    // 受保护端点：用换得的会话 token 调 get-session
    const secret = process.env.BETTER_AUTH_SECRET ?? "";
    expect(secret.length).toBeGreaterThan(0);
    const cookieName = fixture.cookie.split("=")[0] ?? "better-auth.session_token";
    const protectedRes = await e2eFetch("/api/auth/get-session", {
      headers: { cookie: `${cookieName}=${signedSessionCookie(accessToken, secret)}` },
    });
    expect(protectedRes.status).toBe(200);
    const protectedBody = await readJsonObject(protectedRes);
    const protectedUser = recordOf(protectedBody.user);
    expect(protectedUser?.id).toBe(fixture.userId);
    expect(String(protectedUser?.email).toLowerCase()).toBe(fixture.email.toLowerCase());
  });

  it("deny 链：认领 → 拒绝 → token 返回 access_denied", async () => {
    const device = await requestDeviceCode(CLIENT_DENY);
    const claim = await claimDeviceCode(device.userCode);
    expect(claim.status).toBe(200);

    const deny = await e2eFetch(
      "/api/auth/device/deny",
      jsonPostOptions({ userCode: device.userCode }, fixture.cookie),
    );
    expect(deny.status).toBe(200);
    expect((await readJsonObject(deny)).success).toBe(true);

    const row = await readDeviceRow(device.deviceCode);
    expect(row?.status).toBe("denied");
    expect(row?.user_id).toBe(fixture.userId);

    const tokenRes = await requestDeviceToken(device.deviceCode, CLIENT_DENY);
    expect(tokenRes.status).toBe(400);
    expect(await readErrorCode(tokenRes)).toBe("access_denied");
  });

  it("过期分支：expires_at 置为过去 → GET/approve 返回 expired_token", async () => {
    const device = await requestDeviceCode(CLIENT_EXPIRED);
    await withE2ESql(
      (sql) => sql`
        update device_code
        set expires_at = now() - interval '1 minute'
        where device_code = ${device.deviceCode}
      `,
    );

    const verify = await claimDeviceCode(device.userCode);
    expect(verify.status).toBe(400);
    expect(await readErrorCode(verify)).toBe("expired_token");

    const approve = await e2eFetch(
      "/api/auth/device/approve",
      jsonPostOptions({ userCode: device.userCode }, fixture.cookie),
    );
    expect(approve.status).toBe(400);
    expect(await readErrorCode(approve)).toBe("expired_token");

    const row = await readDeviceRow(device.deviceCode);
    expect(row?.status).toBe("pending");
    expect(row?.user_id).toBeNull();
  });
});
