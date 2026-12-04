/**
 * `src/data/app-account-relations.ts` 单元测试（A13 同意 / 最近活动）。
 *
 * 覆盖：同意行映射、活动查询的两次执行顺序与结果分离。SQL 文本不复述。
 */
import { describe, expect, it } from "bun:test";

import {
  getAdminAccountActivity,
  listAdminAccountConsents,
  type AccountRelationsQueryClient,
  type AdminActivityFeedback,
  type AdminActivityNotification,
  type AdminConsentRow,
} from "./app-account-relations";

/**
 * 造一个按调用顺序返回结果的客户端。
 *
 * @param results - 第 n 次调用返回第 n 项
 * @returns 客户端与每次执行的 SQL 数量
 */
function fakeClient(results: unknown[][]): AccountRelationsQueryClient & { calls: number } {
  const client = {
    calls: 0,
    execute: () => {
      const result = results[client.calls] ?? [];
      client.calls += 1;

      return Promise.resolve(result);
    },
  };

  return client;
}

describe("listAdminAccountConsents", () => {
  it("映射同意行", async () => {
    const row: AdminConsentRow = {
      deviceId: "dev_01",
      deviceName: "MacBook",
      state: "granted",
      consentEpoch: 2,
      policyVersion: "2026-10",
      consentedAt: new Date("2026-11-02T00:00:00Z"),
      revokedAt: null,
      updatedAt: new Date("2026-11-02T00:00:00Z"),
    };
    const rows = await listAdminAccountConsents({
      accountId: "acc_01",
      client: fakeClient([[row]]),
    });

    expect(rows).toHaveLength(1);
    expect(rows[0]?.state).toBe("granted");
    expect(rows[0]?.consentEpoch).toBe(2);
  });

  it("无表态设备时返回空数组", async () => {
    expect(await listAdminAccountConsents({ accountId: "acc_01", client: fakeClient([[]]) })).toEqual([]);
  });
});

describe("getAdminAccountActivity", () => {
  it("分别返回通知与反馈", async () => {
    const notification: AdminActivityNotification = {
      notificationId: "ntf_01",
      kind: "protection",
      titleKey: "app.notification.protection",
      severity: "info",
      read: false,
      createdAt: new Date("2026-11-21T00:00:00Z"),
    };
    const feedback: AdminActivityFeedback = {
      feedbackId: "fb_01",
      category: "bug",
      status: "received",
      createdAt: new Date("2026-11-20T00:00:00Z"),
    };
    const client = fakeClient([[notification], [feedback]]);
    const activity = await getAdminAccountActivity({ accountId: "acc_01", client });

    expect(activity.notifications[0]?.notificationId).toBe("ntf_01");
    expect(activity.feedback[0]?.feedbackId).toBe("fb_01");
    expect(client.calls).toBe(2);
  });

  it("两侧皆空时返回两个空数组", async () => {
    const activity = await getAdminAccountActivity({
      accountId: "acc_01",
      client: fakeClient([[], []]),
    });

    expect(activity.notifications).toEqual([]);
    expect(activity.feedback).toEqual([]);
  });
});
