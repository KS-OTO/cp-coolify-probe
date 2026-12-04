/**
 * devices 契约单测（P1-04）：route 表、security 声明、错误契约与状态映射。
 *
 * `.route()` 来自 `@orpc/openapi/extensions/route` 的 side-effect 扩展，
 * 生产侧由 contracts.ts 自行注册；本测试按 rule-data 同款显式注册一次。
 */
import "@orpc/openapi/extensions/route";
import { getOpenAPIMeta } from "@orpc/openapi";

import { describe, expect, it } from "bun:test";

import { DEVICE_ERROR_STATUS_MAP, deviceErrors, devicesContract } from "./contracts";

/** 文档口径路由表（七端点，含 APP API-60 清单） */
const ROUTE_TABLE = [
  ["register", "POST", "/api/v1/devices/register", 201, "devices"],
  ["list", "GET", "/api/v1/devices", 200, "devices"],
  ["claim", "POST", "/api/v1/devices/self/claim", 200, "devices"],
  ["renew", "POST", "/api/v1/devices/{deviceId}/token:renew", 200, "devices"],
  ["heartbeat", "POST", "/api/v1/devices/self/heartbeat", 200, "devices"],
  ["consent", "PUT", "/api/v1/stats/consent", 200, "stats"],
  ["deviceAction", "DELETE", "/api/v1/devices/{deviceId}", 200, "devices"],
] as const;

describe("devicesContract（设备域 + 统计同意，七端点）", () => {
  it("路由键恰为七端点", () => {
    expect(Object.keys(devicesContract).toSorted()).toEqual([
      "claim",
      "consent",
      "deviceAction",
      "heartbeat",
      "list",
      "register",
      "renew",
    ]);
  });

  it("method/path/successStatus/tags 与计划一致", () => {
    for (const [name, method, path, successStatus, tag] of ROUTE_TABLE) {
      const meta = getOpenAPIMeta(devicesContract[name]);
      expect(meta?.method, name).toBe(method);
      expect(meta?.path, name).toBe(path);
      expect(meta?.successStatus, name).toBe(successStatus);
      expect(meta?.tags, name).toEqual([tag]);
    }
  });

  it("每端点 description ≥20 字符（OpenAPI 门禁要求）", () => {
    for (const [name, contract] of Object.entries(devicesContract)) {
      const meta = getOpenAPIMeta(contract);
      expect(meta?.description?.length ?? 0, name).toBeGreaterThanOrEqual(20);
      expect(meta?.summary?.length ?? 0, name).toBeGreaterThan(0);
    }
  });

  it("security 声明：register 公开 / claim 账号 / 动作与清单双通道 / 其余设备令牌", () => {
    const spec = (name: keyof typeof devicesContract) => {
      const meta = getOpenAPIMeta(devicesContract[name]);
      const fn = meta?.spec as ((current: object) => { security: unknown }) | undefined;
      return fn?.({})?.security;
    };
    expect(spec("register")).toEqual([]);
    expect(spec("claim")).toEqual([{ appJwtAuth: [] }]);
    expect(spec("list")).toEqual([{ deviceTokenAuth: [] }, { appJwtAuth: [] }]);
    expect(spec("renew")).toEqual([{ deviceTokenAuth: [] }]);
    expect(spec("heartbeat")).toEqual([{ deviceTokenAuth: [] }]);
    expect(spec("consent")).toEqual([{ deviceTokenAuth: [] }]);
    expect(spec("deviceAction")).toEqual([{ deviceTokenAuth: [] }, { appJwtAuth: [] }]);
  });

  it("claim 出参含 accountId / deviceId（D-12：端侧免二次查询）", () => {
    const [output] = devicesContract.claim["~orpc"].outputSchemas as unknown as Array<{
      shape: Record<string, unknown>;
      safeParse: (value: unknown) => { success: boolean };
    }>;
    expect(Object.keys(output!.shape).toSorted()).toEqual(["accountId", "deviceId", "joinedAt", "reactivated"]);
    expect(output!.safeParse({ joinedAt: "2026-11-20T00:00:00.000Z", reactivated: false }).success).toBe(false);
    expect(
      output!.safeParse({
        accountId: "acc_01",
        deviceId: "dev_01",
        joinedAt: "2026-11-20T00:00:00.000Z",
        reactivated: true,
      }).success,
    ).toBe(true);
  });

  it("错误契约挂 deviceErrors 全集", () => {
    for (const [name, contract] of Object.entries(devicesContract)) {
      expect(Object.keys(contract["~orpc"].errorMap), name).toEqual(Object.keys(deviceErrors));
    }
  });
});

describe("DEVICE_ERROR_STATUS_MAP", () => {
  it("EC-nn → HTTP 状态（同意三码：proof 422 / 纪元 403 / 冲突 409）", () => {
    expect(DEVICE_ERROR_STATUS_MAP).toEqual({
      "EC-03": 401,
      "EC-31": 403,
      "EC-04": 401,
      "EC-29": 403,
      "EC-30": 404,
      "EC-54": 400,
      "EC-55": 422,
      "EC-59": 422,
      "EC-67": 403,
      "EC-86": 409,
      "EC-98": 409,
      "EC-99": 409,
      "EC-903": 410,
      RATE_LIMITED: 429,
    });
  });
});
