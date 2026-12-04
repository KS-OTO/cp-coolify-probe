/**
 * 强制 2FA 设置流程 E2E：
 * 管理端开启 TWO_FACTOR_KEY → 未绑定用户页面重定向 / 接口 403 →
 * 官方 TOTP enable/verify 完成绑定 → 接口恢复 → 清理策略。
 */
import { createHmac } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "bun:test";

import { withE2ESql } from "../shared/e2e-db";
import {
  ADMIN_EMAIL,
  E2E_USER_PASSWORD,
  collectSessionCookie,
  deleteE2EUser,
  e2eFetch,
  e2eGate,
  jsonPostOptions,
  provisionUser,
  recordOf,
} from "./helpers";

const TWO_FACTOR_KEY = ["security", "2fa_required"].join(".");
const E = await e2eGate();
// 该用例会短暂改写全局安全策略（影响同进程并发的其它 E2E spec），
// 默认不在全量 E2E 中并发执行；发布验收以 E2E_2FA_REQUIRED=1 单独运行。
const describeE2E = E.ready && process.env.E2E_2FA_REQUIRED === "1" ? describe : describe.skip;

const state: {
  userId: string;
  cookie: string;
  adminCookie: string;
  original: string | null;
  enabled: boolean;
} = { userId: "", cookie: "", adminCookie: "", original: null, enabled: false };

function base32Decode(input: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = input.toUpperCase().replace(/=+$/g, "");
  const bytes: number[] = [];
  let bits = 0;
  let value = 0;
  for (const char of clean) {
    const index = alphabet.indexOf(char);
    if (index < 0) continue;
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** RFC 6238 TOTP（HMAC-SHA1 / 30s / 6 位）。 */
function totp(secret: string, timestamp = Date.now()): string {
  const counter = Math.floor(timestamp / 1000 / 30);
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac("sha1", base32Decode(secret)).update(buffer).digest();
  const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f;
  const binary =
    (((hmac[offset] ?? 0) & 0x7f) << 24) |
    (((hmac[offset + 1] ?? 0) & 0xff) << 16) |
    (((hmac[offset + 2] ?? 0) & 0xff) << 8) |
    ((hmac[offset + 3] ?? 0) & 0xff);
  return String(binary % 1_000_000).padStart(6, "0");
}

async function setRequiredDirect(value: boolean): Promise<void> {
  await withE2ESql(
    (sql) => sql`
      insert into system_settings (key, value, updated_at)
      values (${TWO_FACTOR_KEY}, ${value ? "true" : "false"}, now())
      on conflict (key) do update set value = excluded.value, updated_at = now()
    `,
  );
}

async function setRequiredViaAdmin(value: boolean): Promise<void> {
  const res = await e2eFetch("/api/rpc/system/settings", {
    method: "PATCH",
    headers: {
      "content-type": "application/json",
      cookie: [state.adminCookie].join(""),
      origin: process.env.E2E_ORIGIN ?? "http://localhost:3000",
    },
    body: JSON.stringify({ settings: { [TWO_FACTOR_KEY]: value ? "true" : "false" } }),
  });
  expect(res.status, await res.clone().text()).toBe(200);
}

beforeAll(async () => {
  if (!E.ready || process.env.E2E_2FA_REQUIRED !== "1") return;
  const user = await provisionUser("2fa-required");
  state.userId = user.id;
  state.cookie = user.cookie;
  const admin = await e2eFetch(
    "/api/auth/sign-in/email",
    jsonPostOptions({
      email: ADMIN_EMAIL,
      password: process.env.E2E_ADMIN_PASSWORD ?? process.env.ADMIN_PASSWORD ?? "",
    }),
  );
  state.adminCookie = collectSessionCookie(admin);
  const rows = await withE2ESql(
    (sql) => sql<{ value: string }[]>`
      select value from system_settings where key = ${TWO_FACTOR_KEY} limit 1
    `,
  );
  state.original = rows[0]?.value ?? null;
  await setRequiredViaAdmin(true);
  state.enabled = true;
});

afterAll(async () => {
  if (!E.ready) return;
  if (state.enabled) {
    await setRequiredDirect(state.original === "true").catch(() => undefined);
    await Bun.sleep(3_200);
  }
  if (state.userId) await deleteE2EUser(state.userId).catch(() => undefined);
});

describeE2E("强制 2FA 设置流程", () => {
  it("未绑定：页面重定向到安全设置，接口 403", async () => {
    const page = await e2eFetch("/zh-CN/dashboard", {
      headers: { cookie: state.cookie },
    });
    expect(page.status).toBeGreaterThanOrEqual(300);
    expect(page.status).toBeLessThan(400);
    expect(page.headers.get("location") ?? "").toContain("/dashboard/settings/security");

    const api = await e2eFetch("/api/rpc/notifications", {
      headers: { cookie: state.cookie },
    });
    expect(api.status).toBe(403);
  }, 20_000);

  it("管理后台同样被重定向，但安全设置页可访问", async () => {
    const admin = await e2eFetch("/zh-CN/admin", {
      headers: { cookie: state.adminCookie },
    });
    expect(admin.status).toBeGreaterThanOrEqual(300);
    expect(admin.headers.get("location") ?? "").toContain("/dashboard/settings/security");

    const settings = await e2eFetch("/zh-CN/dashboard/settings/security", {
      headers: { cookie: state.cookie },
    });
    expect(settings.status).toBe(200);
  }, 20_000);

  it("官方 TOTP 绑定后接口恢复", async () => {
    const enable = await e2eFetch(
      "/api/auth/two-factor/enable",
      jsonPostOptions({ password: E2E_USER_PASSWORD }, state.cookie),
    );
    expect(enable.status, await enable.clone().text()).toBe(200);
    const body = recordOf(await enable.json().catch(() => ({}))) ?? {};
    const uri = typeof body.totpURI === "string" ? body.totpURI : "";
    const secret = uri ? (new URL(uri).searchParams.get("secret") ?? "") : "";
    expect(secret).not.toBe("");

    const verify = await e2eFetch(
      "/api/auth/two-factor/verify-totp",
      jsonPostOptions({ code: totp(secret) }, state.cookie),
    );
    expect(verify.status, await verify.clone().text()).toBe(200);
    state.cookie = collectSessionCookie(verify) || state.cookie;

    const api = await e2eFetch("/api/rpc/notifications", {
      headers: { cookie: state.cookie },
    });
    expect(api.status).toBe(200);
  }, 20_000);
});
