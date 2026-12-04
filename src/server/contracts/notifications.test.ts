import { getOpenAPIMeta } from "@orpc/openapi";

import { describe, it, expect } from "bun:test";

import {
  adminSendNotificationInputSchema,
  notificationListOutputSchema,
  notificationSchema,
  notificationsContract,
} from "./notifications";

const isoDate = "2026-01-01T00:00:00.000Z";

const validNotification = {
  id: "n1",
  type: "system",
  title: "系统维护",
  content: "今晚 2 点维护",
  link: null,
  isRead: false,
  createdAt: isoDate,
};

describe("notificationsContract 结构", () => {
  it("包含全部契约路由", () => {
    for (const key of ["list", "unreadCount", "markRead", "markAllRead", "adminSend"]) {
      expect(notificationsContract[key as keyof typeof notificationsContract], `缺少 ${key}`).toBeDefined();
    }
  });

  it("markRead 路由为 POST /notifications/{id}/read", () => {
    expect(getOpenAPIMeta(notificationsContract.markRead)?.method).toBe("POST");
    expect(getOpenAPIMeta(notificationsContract.markRead)?.path).toBe("/notifications/{id}/read");
  });
});

describe("notificationSchema（通知 DTO）", () => {
  it("接受合法通知", () => {
    expect(notificationSchema.parse(validNotification).type).toBe("system");
  });

  it("type 枚举外拒绝", () => {
    expect(notificationSchema.safeParse({ ...validNotification, type: "marketing" }).success).toBe(false);
  });
});

describe("notificationListOutputSchema（分页响应）", () => {
  it("接受 items + 分页形状", () => {
    const parsed = notificationListOutputSchema.parse({
      items: [validNotification],
      total: 1,
      page: 1,
      pageSize: 20,
    });
    expect(parsed.items).toHaveLength(1);
  });

  it("items 元素非法拒绝", () => {
    expect(
      notificationListOutputSchema.safeParse({
        items: [{ id: "n1" }],
        total: 1,
        page: 1,
        pageSize: 20,
      }).success,
    ).toBe(false);
  });
});

describe("adminSendNotificationInputSchema（管理员发送）", () => {
  it("targetType=all 仅需 title/content/type", () => {
    expect(
      adminSendNotificationInputSchema.safeParse({
        targetType: "all",
        title: "公告",
        content: "内容",
        type: "system",
      }).success,
    ).toBe(true);
  });

  it("targetType=role 接受 targetRole", () => {
    expect(
      adminSendNotificationInputSchema.safeParse({
        targetType: "role",
        targetRole: "admin",
        title: "公告",
        content: "内容",
        type: "system",
      }).success,
    ).toBe(true);
  });

  it("targetType=user 接受 targetUserId", () => {
    expect(
      adminSendNotificationInputSchema.safeParse({
        targetType: "user",
        targetUserId: "u1",
        title: "公告",
        content: "内容",
        type: "system",
      }).success,
    ).toBe(true);
  });

  it("targetType 枚举外拒绝", () => {
    expect(
      adminSendNotificationInputSchema.safeParse({
        targetType: "group",
        title: "a",
        content: "b",
        type: "system",
      }).success,
    ).toBe(false);
  });

  it("title 超长（>100）拒绝", () => {
    expect(
      adminSendNotificationInputSchema.safeParse({
        targetType: "all",
        title: "x".repeat(101),
        content: "b",
        type: "system",
      }).success,
    ).toBe(false);
  });

  it("content 超长（>2000）拒绝", () => {
    expect(
      adminSendNotificationInputSchema.safeParse({
        targetType: "all",
        title: "a",
        content: "x".repeat(2001),
        type: "system",
      }).success,
    ).toBe(false);
  });

  it("空 title / content 拒绝", () => {
    expect(
      adminSendNotificationInputSchema.safeParse({
        targetType: "all",
        title: "",
        content: "b",
        type: "system",
      }).success,
    ).toBe(false);
    expect(
      adminSendNotificationInputSchema.safeParse({
        targetType: "all",
        title: "a",
        content: "",
        type: "system",
      }).success,
    ).toBe(false);
  });
});
