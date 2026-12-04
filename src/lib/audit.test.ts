/**
 * 用户故事：作为系统，我需要让 7 个 Server Action 的审计写入行为收敛到
 * 单一实现（A5 多角色审查），且审计失败绝不阻断业务操作。
 *
 * 覆盖（src/lib/audit.ts）：
 * - recordAudit：操作者/IP 取自当前会话与请求头（getCachedSession + resolveClientIp）
 * - 审计写入失败静默（与登录审计同口径）
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

mock.module("next/headers", () => ({ headers: async () => new Headers() }));

const mockInsertOperationLog = mock(async () => {});
mock.module("@/data/audit-logs", () => ({
  insertOperationLog: mockInsertOperationLog,
}));

const mockGetCachedSession = mock(async () => null);
mock.module("@/lib/auth/cached-session", () => ({
  getCachedSession: mockGetCachedSession,
}));

const { recordAudit } = await import("./audit");

beforeEach(() => {
  mockInsertOperationLog.mockReset();
  mockGetCachedSession.mockReset();
  mockInsertOperationLog.mockResolvedValue(undefined);
  mockGetCachedSession.mockResolvedValue({ user: { id: "u1", name: "Alice" } });
});

describe("recordAudit（A5 共享审计）", () => {
  it("写入操作日志：操作者取当前会话，targetId/summary 透传", async () => {
    await recordAudit("UPDATE", "user", "u-target", "管理员重置密码");

    expect(mockInsertOperationLog).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "u1",
        userName: "Alice",
        operationType: "UPDATE",
        targetResource: "user",
        targetId: "u-target",
        summary: "管理员重置密码",
      }),
    );
  });

  it("targetId 可为空（不传 undefined）", async () => {
    await recordAudit("LOGIN", "users", undefined, "登录");
    expect(mockInsertOperationLog).toHaveBeenCalledWith(expect.objectContaining({ targetId: undefined }));
  });

  it("会话缺失时操作者字段为空（不抛错）", async () => {
    mockGetCachedSession.mockResolvedValue(null);
    await recordAudit("CREATE", "role", "r1", "创建角色");
    expect(mockInsertOperationLog).toHaveBeenCalledWith(
      expect.objectContaining({ userId: undefined, userName: undefined }),
    );
  });

  it("审计写入失败静默（不阻断业务）", async () => {
    mockInsertOperationLog.mockRejectedValue(new Error("db down"));
    // 不抛错即通过
    await recordAudit("DELETE", "user", "u1", "删除用户");
  });
});
