/**
 * 通知域路由出口单测（P3-04）：键集合 + 映射表与契约同源。
 */
import { describe, expect, it } from "bun:test";

import { NOTIFICATION_ERROR_STATUS_MAP as sourceMap } from "./contracts";
import * as routerModule from "./router";

describe("notifications router", () => {
  it("导出处理器与映射表", () => {
    expect(Object.keys(routerModule).toSorted()).toEqual(["NOTIFICATION_ERROR_STATUS_MAP", "notificationsRouter"]);
    expect(Object.keys(routerModule.notificationsRouter).toSorted()).toEqual(["listNotifications", "markRead"]);
  });

  it("映射表与契约一致", () => {
    expect(routerModule.NOTIFICATION_ERROR_STATUS_MAP).toEqual(sourceMap);
  });
});
