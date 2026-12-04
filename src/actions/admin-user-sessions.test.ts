/// <reference lib="dom" />
/**
 * 详情页会话 Server Action 测试（官方 admin 通道薄壳）。
 *
 * - 成功：透传 serverClient.users.sessions / revokeSession 结果
 * - 失败：未知错误归一 INTERNAL_ERROR（不泄露内部细节）
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const mockSessions = mock(async () => [
  {
    id: "s1",
    ipAddress: "127.0.0.1",
    userAgent: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    expiresAt: "2026-01-08T00:00:00.000Z",
    impersonatedBy: null,
  },
]);
const mockRevokeSession = mock(async () => ({ success: true }));

mock.module("@/lib/api/orpc.server", () => ({
  serverClient: {
    users: {
      sessions: mockSessions,
      revokeSession: mockRevokeSession,
    },
  },
}));

const { adminListUserSessions, adminRevokeUserSession } = await import("@/actions/admin-user-sessions");

beforeEach(() => {
  mockSessions.mockReset();
  mockRevokeSession.mockReset();
  mockSessions.mockResolvedValue([
    {
      id: "s1",
      ipAddress: "127.0.0.1",
      userAgent: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      expiresAt: "2026-01-08T00:00:00.000Z",
      impersonatedBy: null,
    },
  ]);
  mockRevokeSession.mockResolvedValue({ success: true });
});

describe("adminListUserSessions", () => {
  it("成功：按用户 ID 透传会话列表", async () => {
    const result = await adminListUserSessions("u1");
    expect(mockSessions).toHaveBeenCalledWith({ id: "u1" });
    expect(result.ok).toBe(true);
    expect(result.data).toHaveLength(1);
  });

  it("失败：归一 INTERNAL_ERROR 与模糊文案", async () => {
    mockSessions.mockRejectedValueOnce(new Error("db down"));
    const result = await adminListUserSessions("u1");
    expect(result.ok).toBe(false);
    expect(result.error).toEqual({ code: "INTERNAL_ERROR", message: "查询会话失败" });
  });
});

describe("adminRevokeUserSession", () => {
  it("成功：透传 userId/sessionId 到官方吊销 procedure", async () => {
    const result = await adminRevokeUserSession({ userId: "u1", sessionId: "s1" });
    expect(mockRevokeSession).toHaveBeenCalledWith({ id: "u1", sessionId: "s1" });
    expect(result).toEqual({ ok: true, data: { success: true } });
  });

  it("失败：归一 INTERNAL_ERROR", async () => {
    mockRevokeSession.mockRejectedValueOnce(new Error("boom"));
    const result = await adminRevokeUserSession({ userId: "u1", sessionId: "s1" });
    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("INTERNAL_ERROR");
  });
});
