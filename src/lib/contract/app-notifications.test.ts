/**
 * 通知读模型契约单测（P3-04 / APP API-36）。
 *
 * 锁口径常量与枚举守卫：类别全集、保留窗口、分页上限、频控窗口。
 */
import { describe, expect, it } from "bun:test";

import {
  NOTIFICATION_KINDS,
  NOTIFICATION_PAGE_SIZE,
  NOTIFICATION_PAGE_SIZE_MAX,
  NOTIFICATION_READ_IDS_MAX,
  NOTIFICATION_READ_LIMIT_MAX,
  NOTIFICATION_RATE_WINDOW_MS,
  NOTIFICATION_RETENTION_DAYS,
  NOTIFICATION_SCOPES,
  isNotificationKind,
  isNotificationScope,
} from "./app-notifications";

describe("通知契约常量", () => {
  it("类别全集与 APP 06:260 对齐（7 类）", () => {
    expect([...NOTIFICATION_KINDS]).toEqual([
      "protection",
      "policy",
      "device",
      "subscription",
      "community",
      "groupAlert",
      "statsConsent",
    ]);
  });

  it("保留 30 天、单页 50、标记上限 200", () => {
    expect(NOTIFICATION_RETENTION_DAYS).toBe(30);
    expect(NOTIFICATION_PAGE_SIZE).toBe(50);
    expect(NOTIFICATION_PAGE_SIZE_MAX).toBe(50);
    expect(NOTIFICATION_READ_IDS_MAX).toBe(200);
    expect(NOTIFICATION_READ_LIMIT_MAX).toBe(30);
  });

  it("视角只有 self / group，频控窗口 1 分钟", () => {
    expect([...NOTIFICATION_SCOPES]).toEqual(["self", "group"]);
    expect(NOTIFICATION_RATE_WINDOW_MS).toBe(60_000);
  });
});

describe("守卫", () => {
  it("类别守卫只放行全集内值（大小写敏感）", () => {
    expect(isNotificationKind("groupAlert")).toBe(true);
    expect(isNotificationKind("groupalert")).toBe(false);
    expect(isNotificationKind("unknown")).toBe(false);
  });

  it("视角守卫不放行空值与其它字符串", () => {
    expect(isNotificationScope("group")).toBe(true);
    expect(isNotificationScope("all")).toBe(false);
    expect(isNotificationScope("")).toBe(false);
  });
});
