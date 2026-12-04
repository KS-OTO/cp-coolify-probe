/**
 * `devicesAdminContract` 单测：路由表、文档必填项、错误契约键、入参边界。
 *
 * `.route()` 属 @orpc/openapi/extensions/route 的 side-effect 扩展，此处显式注册。
 */
import "@orpc/openapi/extensions/route";
import { getOpenAPIMeta } from "@orpc/openapi";

import { describe, expect, it } from "bun:test";

import { devicesAdminContract, unbindDeviceInputSchema } from "./admin-contracts";

/** 管理面路由表（与设计稿 §3.8 一致） */
const ROUTE_TABLE = [
  ["unbind", "POST", "/devices/{deviceId}/unbind"],
  ["forceLogout", "POST", "/devices/{deviceId}/force-logout"],
] as const;

/** 通用错误集中与本域相关的子集（`commonErrors` 含模板扩展码，按包含断言） */
const REQUIRED_ERRORS = [
  "VALIDATION_ERROR",
  "UNAUTHORIZED",
  "FORBIDDEN",
  "NOT_FOUND",
  "RATE_LIMITED",
  "INTERNAL_ERROR",
] as const;

describe("devicesAdminContract", () => {
  it("路由键恰为两个处置动作", () => {
    expect(Object.keys(devicesAdminContract).toSorted()).toEqual(["forceLogout", "unbind"]);
  });

  it("method/path/tags 与设计稿一致", () => {
    for (const [name, method, path] of ROUTE_TABLE) {
      const meta = getOpenAPIMeta(devicesAdminContract[name]);
      expect(meta?.method, name).toBe(method);
      expect(meta?.path, name).toBe(path);
      expect(meta?.tags, name).toEqual(["devices"]);
    }
  });

  it("description 声明权限点且长度 ≥20", () => {
    for (const [name, contract] of Object.entries(devicesAdminContract)) {
      const description = getOpenAPIMeta(contract as typeof devicesAdminContract.unbind)?.description ?? "";
      expect(description.length, name).toBeGreaterThanOrEqual(20);
      expect(description, name).toContain("internal:devices:manage");
    }
  });

  it("spec 回调注入 casdoor security", () => {
    for (const [name, contract] of Object.entries(devicesAdminContract)) {
      const spec = getOpenAPIMeta(contract as typeof devicesAdminContract.unbind)?.spec;
      expect(typeof spec, name).toBe("function");
      const operation = (spec as (current: object) => { security: unknown })({});
      expect(operation.security, name).toEqual([{ cookieAuth: [] }, { apiKeyAuth: [] }]);
    }
  });

  it("错误契约覆盖通用错误集子集", () => {
    for (const [name, contract] of Object.entries(devicesAdminContract)) {
      const codes = Object.keys(contract["~orpc"].errorMap);
      for (const code of REQUIRED_ERRORS) {
        expect(codes, `${name}:${code}`).toContain(code);
      }
    }
  });

  it("unbind 拒绝空 confirmName", () => {
    expect(
      unbindDeviceInputSchema.safeParse({ accountId: "acc_01", deviceId: "dev_01", confirmName: "" }).success,
    ).toBe(false);
    expect(
      unbindDeviceInputSchema.safeParse({ accountId: "acc_01", deviceId: "dev_01", confirmName: "Mac" }).success,
    ).toBe(true);
  });
});
