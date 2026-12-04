/**
 * 用户故事：作为管理员，我需要在审计页按用户筛选日志时使用选择器而非
 * 手输 21 位 Nano ID（L4 多角色审查：自由输入 → 用户下拉选择器）。
 *
 * 覆盖（src/actions/dashboard.ts）：
 * - getMyDashboardOverview：未登录 → UNAUTHORIZED
 * - 成功：并行取统计（登录次数/活跃会话/未读通知）与最近 5 条登录活动
 * - DAL 抛错 → INTERNAL_ERROR
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

mock.module("server-only", () => ({}));

const mockRequireUserWithSession = mock(async () => ({
  ok: false,
  error: { code: "UNAUTHORIZED", message: "请先登录" },
}));
mock.module("@/lib/auth/guards", () => ({
  requireUserWithSession: mockRequireUserWithSession,
}));

const mockGetUserDashboardOverview = mock(async () => ({
  loginCount: 12,
  activeSessions: 2,
  unreadNotifications: 1,
  lastLoginAt: new Date("2026-08-01T00:00:00Z"),
}));
const mockListRecentLoginLogs = mock(async () => []);
mock.module("@/data/profile", () => ({
  getUserDashboardOverview: mockGetUserDashboardOverview,
  listRecentLoginLogs: mockListRecentLoginLogs,
}));

const mockListPublicAnnouncements = mock(async () => ({ items: [], total: 0 }));
mock.module("@/data/content-announcements", () => ({
  listPublicAnnouncements: mockListPublicAnnouncements,
}));

const { getMyDashboardOverview, getRecentAnnouncements } = await import("./dashboard");

const adminSession = {
  user: { id: "u1", email: "alice@example.com", name: "Alice", role: "user" },
};

beforeEach(() => {
  mockRequireUserWithSession.mockReset();
  mockGetUserDashboardOverview.mockReset();
  mockListRecentLoginLogs.mockReset();
  mockListPublicAnnouncements.mockReset();

  mockRequireUserWithSession.mockResolvedValue({ ok: true, session: adminSession });
  mockGetUserDashboardOverview.mockResolvedValue({
    loginCount: 12,
    activeSessions: 2,
    unreadNotifications: 1,
    lastLoginAt: new Date("2026-08-01T00:00:00Z"),
  });
  mockListRecentLoginLogs.mockResolvedValue([
    {
      id: "log-1",
      createdAt: new Date("2026-08-01T00:00:00Z"),
      result: "success",
      failReason: null,
    },
  ]);
  mockListPublicAnnouncements.mockResolvedValue({
    items: [
      {
        id: "ann-1",
        title: "系统维护公告",
        contentType: "rich",
        alertVariant: null,
        isPinned: true,
        createdAt: "2026-08-10T00:00:00.000Z",
      },
    ],
    total: 1,
  });
});

describe("getMyDashboardOverview（U8 工作台真实化）", () => {
  it("未登录 → UNAUTHORIZED", async () => {
    mockRequireUserWithSession.mockResolvedValue({
      ok: false,
      error: { code: "UNAUTHORIZED", message: "请先登录" },
    });

    const result = await getMyDashboardOverview();

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("UNAUTHORIZED");
    expect(mockGetUserDashboardOverview).not.toHaveBeenCalled();
  });

  it("成功：并行返回统计与最近活动", async () => {
    const result = await getMyDashboardOverview();

    expect(result.ok).toBe(true);
    const data = result.data as {
      stats: { loginCount: number; activeSessions: number; unreadNotifications: number };
      activities: unknown[];
    };
    expect(data.stats.loginCount).toBe(12);
    expect(data.stats.activeSessions).toBe(2);
    expect(data.stats.unreadNotifications).toBe(1);
    expect(data.activities).toHaveLength(1);
    expect(mockGetUserDashboardOverview).toHaveBeenCalledWith("u1");
    expect(mockListRecentLoginLogs).toHaveBeenCalledWith("u1", 5);
  });

  it("DAL 抛错 → INTERNAL_ERROR", async () => {
    mockGetUserDashboardOverview.mockRejectedValue(new Error("db down"));

    const result = await getMyDashboardOverview();

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("INTERNAL_ERROR");
  });
});

describe("getRecentAnnouncements（#8 工作台最新公告）", () => {
  it("未登录 → UNAUTHORIZED", async () => {
    mockRequireUserWithSession.mockResolvedValue({
      ok: false,
      error: { code: "UNAUTHORIZED", message: "请先登录" },
    });

    const result = await getRecentAnnouncements();

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("UNAUTHORIZED");
    expect(mockListPublicAnnouncements).not.toHaveBeenCalled();
  });

  it("成功：按会话角色（web 渠道）返回最近 5 条", async () => {
    const result = await getRecentAnnouncements();

    expect(result.ok).toBe(true);
    const data = result.data as Array<{ id: string; title: string }>;
    expect(data).toHaveLength(1);
    expect(data[0].id).toBe("ann-1");
    // 角色来自会话 user.role；page=1 pageSize=5
    expect(mockListPublicAnnouncements).toHaveBeenCalledWith("web", ["user"], expect.any(Date), 1, 5);
  });

  it("DAL 抛错 → INTERNAL_ERROR", async () => {
    mockListPublicAnnouncements.mockRejectedValue(new Error("db down"));

    const result = await getRecentAnnouncements();

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("INTERNAL_ERROR");
  });
});
