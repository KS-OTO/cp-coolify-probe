/**
 * 通知域契约单测（P3-04 / APP API-36、API-37）。
 *
 * 锁路径/方法/成功码/安全方案与「一个 EC 一个 HTTP 状态」的对外映射：
 * 视角与越权同 `403 EC-29`，游标/组合非法同 `422 EC-55`。
 */
import { getOpenAPIMeta } from "@orpc/openapi";

import { describe, expect, it } from "bun:test";

import {
  NOTIFICATION_ERROR_CODES,
  NOTIFICATION_ERROR_STATUS_MAP,
  notificationErrors,
  notificationsContract,
} from "./contracts";

describe("notificationsContract", () => {
  it("只暴露两个端点", () => {
    expect(Object.keys(notificationsContract).toSorted()).toEqual(["listNotifications", "markRead"]);
  });

  it("路径/方法/成功码/分组固定", () => {
    const list = getOpenAPIMeta(notificationsContract.listNotifications);
    expect(list?.method).toBe("GET");
    expect(list?.path).toBe("/api/v1/notifications");
    expect(list?.successStatus).toBe(200);
    expect(list?.tags).toEqual(["notifications"]);

    const mark = getOpenAPIMeta(notificationsContract.markRead);
    expect(mark?.method).toBe("PATCH");
    expect(mark?.path).toBe("/api/v1/notifications");
    expect(mark?.successStatus).toBe(200);
    expect(mark?.tags).toEqual(["notifications"]);
  });

  it("两个端点都声明双通道安全方案", () => {
    for (const procedure of [notificationsContract.listNotifications, notificationsContract.markRead]) {
      const spec = getOpenAPIMeta(procedure)?.spec?.({}) as { security?: Array<Record<string, string[]>> } | undefined;
      expect(spec?.security).toEqual([{ deviceTokenAuth: [] }, { appJwtAuth: [] }]);
    }
  });

  it("错误码集合固定", () => {
    expect(Object.keys(notificationErrors).toSorted()).toEqual(Object.values(NOTIFICATION_ERROR_CODES).toSorted());
  });

  it("错误码 → HTTP 状态整表固定", () => {
    expect(NOTIFICATION_ERROR_STATUS_MAP).toEqual({
      "EC-03": 401,
      "EC-29": 403,
      "EC-54": 400,
      "EC-55": 422,
      RATE_LIMITED: 429,
      "EC-901": 503,
    });
  });
});
