/**
 * 系统设置分组持久化助手测试。
 *
 * 覆盖：成功写库 + 分组审计、失败错误映射、审计失败不阻断保存。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));
mock.module("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "1.2.3.4" }) }));

const mockUpdate = mock(async () => ({ ok: true }));
mock.module("@/lib/api/orpc.server", () => ({
  serverClient: { system: { settings: { update: mockUpdate } } },
}));

const mockGetSession = mock(async () => ({
  user: { id: "admin-1", name: "管理员", role: "admin" },
}));
mock.module("@/lib/auth/cached-session", () => ({ getCachedSession: mockGetSession }));

const mockAudit = mock(async () => undefined);
mock.module("@/extensions/internal/operation-audit", () => ({
  writeOperationAudit: mockAudit,
}));
mock.module("@/data/audit-logs", () => ({
  observeAuditWriteFailure: () => undefined,
}));

// 受测模块必须在 mock.module 注册之后加载（Bun mock 语义）
const { persistGroup } = await import("./system-settings-persist");

beforeEach(() => {
  mockUpdate.mockReset();
  mockUpdate.mockResolvedValue({ ok: true });
  mockAudit.mockReset();
  mockAudit.mockResolvedValue(undefined);
  mockGetSession.mockReset();
  mockGetSession.mockResolvedValue({
    user: { id: "admin-1", name: "管理员", role: "admin" },
  });
});

describe("persistGroup", () => {
  it("写库成功后补一条带 group 的审计", async () => {
    await expect(persistGroup("site", { "site.name": "Acme" })).resolves.toEqual({ ok: true });

    expect(mockUpdate).toHaveBeenCalledWith({ settings: { "site.name": "Acme" } });
    expect(mockAudit).toHaveBeenCalledTimes(1);
    const [audit] = mockAudit.mock.calls[0] as [Record<string, unknown>];
    expect(audit).toMatchObject({
      action: "system.update",
      resource: "system",
      targetId: "site",
      userId: "admin-1",
      metadata: { group: "site" },
    });
  });

  it("写库失败 → 返回错误 ActionResult，且不写分组审计", async () => {
    mockUpdate.mockRejectedValueOnce(new Error("db down"));

    const result = await persistGroup("security", { "security.2fa_required": "true" });

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("INTERNAL_ERROR");
    expect(mockAudit).not.toHaveBeenCalled();
  });

  it("审计失败不阻断保存（仍返回 ok）", async () => {
    mockAudit.mockRejectedValueOnce(new Error("audit down"));

    await expect(persistGroup("email", { "email.from_name": "Acme" })).resolves.toEqual({
      ok: true,
    });
  });
});
