/**
 * optionalAuthMiddleware Bearer 分支：公开端点不得因 Key 解析失败打成 401。
 *
 * 覆盖 index.ts 中 `optionalApiKeyContext` 的成功与异常降级路径：
 * - 合法用户 Key → 注入 api-key 身份
 * - 解析异常 → 安静降级为游客
 */
import { mock, describe, it, expect, beforeEach } from "bun:test";

mock.module("server-only", () => ({}));

const mockGetSession = mock(async () => ({
  headers: new Headers(),
  response: { user: null },
}));
mock.module("@/lib/auth", () => ({
  auth: { api: { getSession: mockGetSession } },
}));

const mockResolveApiKeyActor = mock(async () => ({
  ownerId: "u1",
  permissions: null,
  configId: "default",
}));
mock.module("@/lib/auth/api-key-server-plugin", () => ({
  resolveApiKeyActor: mockResolveApiKeyActor,
  keyAllowsPermission: () => true,
}));

const mockGetProfile = mock(async () => ({
  id: "u1",
  email: "key@example.com",
  name: "Key Owner",
  role: "user",
  banned: false,
}));
mock.module("@/data/profile", () => ({ getProfile: mockGetProfile }));

const { optionalAuthMiddleware } = await import("./index");

const Ctx = {
  headers: new Headers({ authorization: "Bearer cp_optional" }),
  user: null,
  authType: "none",
  requestId: "req-optional",
  ip: "127.0.0.1",
} as const;

async function runOptional() {
  let passed: Record<string, unknown> | undefined;
  await (
    optionalAuthMiddleware as unknown as (options: {
      context: typeof Ctx;
      next: (opts: { context: Record<string, unknown> }) => unknown;
    }) => unknown
  )({
    context: Ctx,
    next: (opts) => {
      passed = opts.context;
      return { ok: true };
    },
  });
  return passed;
}

describe("optionalAuthMiddleware Bearer 分支", () => {
  beforeEach(() => {
    mockResolveApiKeyActor.mockReset();
    mockResolveApiKeyActor.mockResolvedValue({
      ownerId: "u1",
      permissions: null,
      configId: "default",
    });
  });

  it("合法用户 Key → 注入 api-key 身份", async () => {
    const passed = await runOptional();
    expect(passed).toMatchObject({
      authType: "api-key",
      user: { id: "u1", email: "key@example.com" },
    });
  });

  it("Key 解析异常 → 降级游客，不抛 401", async () => {
    mockResolveApiKeyActor.mockRejectedValueOnce(new Error("plugin down"));
    const passed = await runOptional();
    expect(passed).toMatchObject({ user: null, authType: "none" });
  });
});
