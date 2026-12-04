/**
 * `src/lib/auth/index.ts` 进程级单例装配。
 *
 * 覆盖：`getAuth()` 返回与顶层 `auth` 同一实例；实例缓存键复用。
 */
import { describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const fakeAuth = { api: { getSession: mock(async () => null) }, handler: mock() };
const mockGetOrCreate = mock((_key: string, factory: () => Promise<unknown>) => factory());

mock.module("better-auth/minimal", () => ({
  betterAuth: mock((_options: unknown) => fakeAuth),
}));
mock.module("./config", () => ({
  buildAuthOptions: mock(async () => ({})),
  parseTrustedProxies: () => [],
  loadOAuthProviders: mock(async () => []),
}));
mock.module("./instance-cache", () => ({
  getOrCreateGlobalPromise: mockGetOrCreate,
}));
mock.module("./startup-config", () => ({ assertAuthStartupConfig: mock(() => {}) }));
mock.module("./captcha-settings", () => ({
  loadCaptchaSettings: mock(async () => ({
    enabled: false,
    provider: "cloudflare-turnstile",
    siteKey: "",
    secretKey: "",
    endpoints: [],
  })),
  invalidateCaptchaSettingsCache: mock(() => {}),
  captchaSettingsFingerprint: mock(() => "fingerprint"),
}));
mock.module("./phone-number-plugin-config", () => ({ buildPhoneNumberOptions: mock(() => ({})) }));
mock.module("./email-outbox", () => ({
  createAuthEmailOutboxInsert: mock(() => async () => {}),
}));
mock.module("@/data/email", () => ({ createAuthEmailEventWriter: mock(() => ({})) }));
mock.module("@/db", () => ({ db: {}, getCurrentAuthTransaction: mock(() => undefined) }));
mock.module("@/db/schema", () => ({}));

const { auth, getAuth } = await import("./index");

describe("auth 实例单例", () => {
  it("getAuth() 与顶层 auth 为同一实例", async () => {
    expect(await getAuth()).toBe(auth);
  });

  it("实例缓存使用固定键，避免 dev 重载重复构造", () => {
    expect(mockGetOrCreate).toHaveBeenCalledWith("__authInstance", expect.any(Function));
    expect(mockGetOrCreate).toHaveBeenCalledWith("__authOAuthProviders", expect.any(Function));
  });
});
