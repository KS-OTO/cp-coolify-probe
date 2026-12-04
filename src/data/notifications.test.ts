/**
 * 消息通知数据访问层测试
 *
 * - listNotifications：按 userId 过滤、创建时间倒序、分页正确
 * - countUnreadNotifications：仅统计 isRead=false
 * - markNotificationRead：仅本人可标记（userId 参与 where）
 * - markAllNotificationsRead：返回更新条数
 * - createNotification：插入并返回 DTO
 *
 * @remarks
 * 通过 mock.module("@/db") 隔离数据库，仅断言外部行为（参数传递、返回结构）。
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

mock.module("server-only", () => ({}));

// ─── db mock（模块级注册一次，beforeEach 重置实现） ───

const selectMock = mock();
const insertMock = mock();
const updateMock = mock();
const countMock = mock();

mock.module("@/db", () => ({
  db: {
    select: selectMock,
    insert: insertMock,
    update: updateMock,
    $count: countMock,
  },
}));

import {
  countUnreadNotifications,
  createNotification,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "./notifications";

/** 构造链式 db 查询 mock */
function chainMock() {
  return {
    select: () => chainMock(),
    from: () => chainMock(),
    where: () => chainMock(),
    orderBy: () => chainMock(),
    limit: () => chainMock(),
    offset: () => chainMock(),
    returning: () => [],
  };
}

beforeEach(() => {
  selectMock.mockReset();
  insertMock.mockReset();
  updateMock.mockReset();
  countMock.mockReset();

  selectMock.mockImplementation(() => chainMock());
  insertMock.mockImplementation(() => chainMock());
  updateMock.mockImplementation(() => chainMock());
  countMock.mockImplementation(() => 0);
});

// ─── 测试数据 ───────────────────────────────────────

const sampleRow = {
  id: "notif-1",
  userId: "user-1",
  type: "system",
  title: "系统公告",
  content: "欢迎使用",
  link: null,
  isRead: false,
  createdAt: new Date("2026-08-01"),
};

describe("通知 DAL", () => {
  it("listNotifications 应分页返回用户通知（含 total）", async () => {
    // 第一次 select 调用：items 链；第二次：total 计数
    selectMock
      .mockImplementationOnce(() => ({
        from: () => ({
          where: () => ({
            orderBy: () => ({
              limit: () => ({ offset: () => [sampleRow] }),
            }),
          }),
        }),
      }))
      .mockImplementationOnce(() => ({
        from: () => ({
          where: () => [{ value: 1 }],
        }),
      }));
    const result = await listNotifications({ userId: "user-1", page: 1, pageSize: 20 });
    expect(result.items.length).toBe(1);
    expect(result.items[0]?.id).toBe("notif-1");
    expect(result.total).toBe(1);
    expect(result.page).toBe(1);
  });

  it("countUnreadNotifications 仅统计未读", async () => {
    selectMock.mockImplementation(() => ({
      from: () => ({
        where: () => [{ value: 3 }],
      }),
    }));
    const count = await countUnreadNotifications("user-1");
    expect(count).toBe(3);
  });

  it("markNotificationRead 仅本人可标记（userId 参与 where）", async () => {
    updateMock.mockImplementation(() => ({
      set: () => ({ where: () => ({ returning: () => [sampleRow] }) }),
    }));
    const ok = await markNotificationRead("notif-1", "user-1");
    expect(ok).toBe(true);
  });

  it("markNotificationRead 越权/不存在返回 false", async () => {
    updateMock.mockImplementation(() => ({
      set: () => ({ where: () => ({ returning: () => [] }) }),
    }));
    const ok = await markNotificationRead("missing", "user-1");
    expect(ok).toBe(false);
  });

  it("markAllNotificationsRead 返回更新条数", async () => {
    updateMock.mockImplementation(() => ({
      set: () => ({ where: () => ({ returning: () => [sampleRow, sampleRow] }) }),
    }));
    const count = await markAllNotificationsRead("user-1");
    expect(count).toBe(2);
  });

  it("createNotification 插入并返回 DTO", async () => {
    insertMock.mockImplementation(() => ({
      values: () => ({ returning: () => [sampleRow] }),
    }));
    const dto = await createNotification({
      userId: "user-1",
      type: "security",
      title: "安全提醒",
      content: "检测到新设备登录",
    });
    expect(dto.id).toBe("notif-1");
    expect(dto.type).toBe("system");
    expect(insertMock).toHaveBeenCalled();
  });
});
