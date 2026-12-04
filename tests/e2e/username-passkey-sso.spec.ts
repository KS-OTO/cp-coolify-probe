/**
 * username / passkey / SSO 插件端点 E2E（第二轮新特性）。
 *
 * 用户故事：
 * - 注册时可选填用户名，用户名可查重、可作为登录标识（大小写归一）；
 * - WebAuthn 通行密钥注册选项端点仅登录后可用（未登录 401），会话可用时返回 challenge；
 * - 组织级 SSO 提供方列表仅登录后可用，未登录 401。
 *
 * 通道：better-auth 官方端点（真实 DB + 真实插件装配）；用户制备走
 * `provisionUser`/sign-up+verify-email 真实链路（A-55，禁止 SQL 直插建号）。
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";

import {
  BASE_URL,
  E2E_USER_PASSWORD,
  collectSessionCookie,
  deleteE2EUser,
  e2eEmail,
  e2eFetch,
  e2eGate,
  followVerifyEmailUrl,
  jsonPostOptions,
  mintEmailVerificationToken,
} from "./helpers";

const E = await e2eGate();
const describeE2E = E.ready ? describe : describe.skip;

/** 唯一用户名（小写字母数字，满足 3–32 与字符集约束） */
function uniqueUsername(tag: string): string {
  return `e2e${tag}${Date.now().toString(36)}`.slice(0, 32);
}

/** 读取 JSON 对象（非对象回空对象） */
async function jsonOf(res: Response): Promise<Record<string, unknown>> {
  const body = (await res.json().catch(() => ({}))) as unknown;
  return body !== null && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
}

const state: {
  userId: string;
  email: string;
  username: string;
  verifiedCookie: string;
  freshCookie: string;
  optionalUserId: string;
} = {
  userId: "",
  email: "",
  username: uniqueUsername("user"),
  verifiedCookie: "",
  freshCookie: "",
  optionalUserId: "",
};

/** 注册带用户名的用户（sign-up → 本地铸造验证令牌 → verify-email 建会话） */
async function provisionUsernameUser(): Promise<{
  id: string;
  email: string;
  cookie: string;
}> {
  const email = e2eEmail("username");
  const res = await e2eFetch(
    "/api/auth/sign-up/email",
    jsonPostOptions({
      email,
      password: E2E_USER_PASSWORD,
      name: "E2E Username",
      username: state.username,
    }),
  );
  expect(res.status, `带用户名注册失败: ${res.status}`).toBe(200);
  const body = await jsonOf(res);
  const user = (body.user ?? {}) as Record<string, unknown>;
  expect(user.username, "注册响应应回写归一化用户名").toBe(state.username);
  const userId = typeof user.id === "string" ? user.id : "";
  expect(userId).toBeTruthy();

  const token = await mintEmailVerificationToken(email, 3600);
  const cookie = await followVerifyEmailUrl(
    BASE_URL,
    `${BASE_URL}/api/auth/verify-email?token=${encodeURIComponent(token)}`,
  );
  return { id: userId, email, cookie };
}

describeE2E("username 注册/查重/登录", () => {
  beforeAll(async () => {
    const created = await provisionUsernameUser();
    state.userId = created.id;
    state.email = created.email;
    state.verifiedCookie = created.cookie;
    expect(state.verifiedCookie, "verify-email 应建立会话").toContain("better-auth.session_token");
  });

  afterAll(async () => {
    // 默认保留数据（A-53）；仅显式 E2E_CLEANUP=1 时清理
    if (!process.env.E2E_CLEANUP) return;
    for (const id of [state.userId, state.optionalUserId]) {
      if (id) await deleteE2EUser(id).catch(() => {});
    }
  });

  it("POST /is-username-available：已占用 → false", async () => {
    const res = await e2eFetch("/api/auth/is-username-available", jsonPostOptions({ username: state.username }));
    expect(res.status).toBe(200);
    expect((await jsonOf(res)).available).toBe(false);
  });

  it("POST /is-username-available：未占用/大小写不敏感 → true", async () => {
    const free = uniqueUsername("free");
    const res = await e2eFetch("/api/auth/is-username-available", jsonPostOptions({ username: free.toUpperCase() }));
    expect(res.status).toBe(200);
    expect((await jsonOf(res)).available).toBe(true);
  });

  it("POST /is-username-available：非法用户名（含连字符）→ 422", async () => {
    const res = await e2eFetch("/api/auth/is-username-available", jsonPostOptions({ username: "bad-name!" }));
    expect(res.status).toBe(422);
  });

  it("POST /sign-in/username：用户名 + 密码 → 200 并建会话", async () => {
    const res = await e2eFetch(
      "/api/auth/sign-in/username",
      jsonPostOptions({ username: state.username, password: E2E_USER_PASSWORD }),
    );
    expect(res.status, `用户名登录失败: ${await res.clone().text()}`).toBe(200);
    const cookie = collectSessionCookie(res);
    expect(cookie).toContain("better-auth.session_token");
    const body = await jsonOf(res);
    const user = (body.user ?? {}) as Record<string, unknown>;
    expect(user.username).toBe(state.username);
    state.freshCookie = cookie;
  });

  it("POST /sign-in/username：错误密码 → 401 INVALID_USERNAME_OR_PASSWORD", async () => {
    const res = await e2eFetch(
      "/api/auth/sign-in/username",
      jsonPostOptions({ username: state.username, password: ["Wrong", "Pass", "1!"].join("") }),
    );
    expect(res.status).toBe(401);
    expect((await jsonOf(res)).code).toBe("INVALID_USERNAME_OR_PASSWORD");
  });

  it("注册时用户名可选：不填 username 的 sign-up 仍成功（user.username 为空）", async () => {
    const email = e2eEmail("username-optional");
    const res = await e2eFetch(
      "/api/auth/sign-up/email",
      jsonPostOptions({ email, password: E2E_USER_PASSWORD, name: "E2E No Username" }),
    );
    expect(res.status).toBe(200);
    const user = ((await jsonOf(res)).user ?? {}) as Record<string, unknown>;
    expect(typeof user.id).toBe("string");
    expect(user.username ?? null).toBeNull();
    state.optionalUserId = typeof user.id === "string" ? user.id : "";
  });
});

describeE2E("passkey 端点装配", () => {
  it("GET /passkey/generate-register-options：未登录 → 401", async () => {
    const res = await e2eFetch("/api/auth/passkey/generate-register-options");
    expect(res.status).toBe(401);
  });

  it("GET /passkey/generate-register-options：登录（新鲜会话）→ 200 且返回 WebAuthn challenge", async () => {
    const fresh = state.freshCookie || state.verifiedCookie;
    expect(fresh, "缺少可用于 passkey 的会话").toBeTruthy();
    const res = await e2eFetch("/api/auth/passkey/generate-register-options", {
      headers: { cookie: fresh },
    });
    expect(res.status, `passkey 注册选项失败: ${await res.clone().text()}`).toBe(200);
    const body = await jsonOf(res);
    expect(typeof body.challenge).toBe("string");
    expect(body.challenge).not.toHaveLength(0);
  });

  it("GET /passkey/list-user-passkeys：登录后 200 且为数组", async () => {
    const res = await e2eFetch("/api/auth/passkey/list-user-passkeys", {
      headers: { cookie: state.freshCookie || state.verifiedCookie },
    });
    expect(res.status).toBe(200);
    expect(Array.isArray(await res.json())).toBe(true);
  });
});

describeE2E("SSO 提供方端点装配", () => {
  it("GET /sso/providers：未登录 → 401", async () => {
    const res = await e2eFetch("/api/auth/sso/providers");
    expect(res.status).toBe(401);
  });

  it("GET /sso/providers：登录 → 200 且 providers 为数组", async () => {
    const res = await e2eFetch("/api/auth/sso/providers", {
      headers: { cookie: state.verifiedCookie },
    });
    expect(res.status).toBe(200);
    const body = await jsonOf(res);
    expect(Array.isArray(body.providers)).toBe(true);
  });
});
