/// <reference lib="dom" />

/**
 * session-hydration SSR 会话种子测试。
 *
 * - 有 getCachedSession 缓存 → setQueryData 到 queryClient（不触发 ensureSession）
 * - 无缓存 → ensureSession 兜底
 * - 返回会话供布局守卫复用
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

const mockSetQueryData = mock(() => {});
const mockQueryClient = { setQueryData: mockSetQueryData };

const mockSession = { user: { id: "u1", name: "张三" }, session: { id: "s1" } };
const mockCachedSession = mock(async () => mockSession);
const mockEnsureSession = mock(async () => mockSession);
const mockSessionOptions = mock(() => ({ queryKey: ["auth", "getSession"] }));

mock.module("next/headers", () => ({ headers: mock(async () => new Headers()) }));
mock.module("@/lib/auth", () => ({ auth: { id: "auth-stub" } }));
mock.module("@/lib/auth/cached-session", () => ({ getCachedSession: mockCachedSession }));
mock.module("@better-auth-ui/core/server", () => ({
  sessionOptionsServer: mockSessionOptions,
  ensureSessionServer: mockEnsureSession,
}));

const { seedSessionQuery } = await import("./session-hydration");

beforeEach(() => {
  mockSetQueryData.mockReset();
  mockEnsureSession.mockReset();
  mockCachedSession.mockReset();
});

describe("seedSessionQuery", () => {
  it("有缓存：setQueryData 官方 key，不触发 ensureSession", async () => {
    mockCachedSession.mockResolvedValue(mockSession);
    const result = await seedSessionQuery(mockQueryClient as never);
    expect(result).toBe(mockSession);
    expect(mockSetQueryData).toHaveBeenCalledWith(["auth", "getSession"], mockSession);
    expect(mockEnsureSession).not.toHaveBeenCalled();
  });

  it("无缓存：ensureSession 兜底并返回", async () => {
    mockCachedSession.mockResolvedValue(null);
    mockEnsureSession.mockResolvedValue(mockSession);
    const result = await seedSessionQuery(mockQueryClient as never);
    expect(result).toBe(mockSession);
    expect(mockEnsureSession).toHaveBeenCalled();
    expect(mockSetQueryData).not.toHaveBeenCalled();
  });
});
