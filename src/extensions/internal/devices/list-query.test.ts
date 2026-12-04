/**
 * `GET /api/v1/devices` 查询参数解析单测（APP API-60 §1.5/§0.6）。
 *
 * `include` 走「未知忽略 + 全未知=全含」，`limit` 走 422 `EC-55`（不是 Zod 的 400）。
 */
import { ORPCError } from "@orpc/server";

import { describe, expect, it } from "bun:test";

import {
  DEVICE_LIST_DEFAULT_LIMIT,
  DEVICE_LIST_MAX_LIMIT,
  parseDeviceListInclude,
  parseDeviceListLimit,
} from "./list-query";

describe("parseDeviceListInclude", () => {
  it("未传 / 空数组 / 全未知 → 全含（且含 consent）", () => {
    expect(parseDeviceListInclude(undefined)).toEqual({
      pendingJoin: true,
      invite: true,
      consent: true,
    });
    expect(parseDeviceListInclude([])).toEqual({ pendingJoin: true, invite: true, consent: true });
    expect(parseDeviceListInclude(["unknown", "another"])).toEqual({
      pendingJoin: true,
      invite: true,
      consent: true,
    });
  });

  it("已知值只开对应项，未知值忽略", () => {
    expect(parseDeviceListInclude(["invite", "unknown"])).toEqual({
      pendingJoin: false,
      invite: true,
      consent: false,
    });
    expect(parseDeviceListInclude(["consent", "consent"])).toEqual({
      pendingJoin: false,
      invite: false,
      consent: true,
    });
  });
});

describe("parseDeviceListLimit", () => {
  it("缺省 50；边界 1/100 放行", () => {
    expect(parseDeviceListLimit(undefined)).toBe(DEVICE_LIST_DEFAULT_LIMIT);
    expect(parseDeviceListLimit("1")).toBe(1);
    expect(parseDeviceListLimit("100")).toBe(DEVICE_LIST_MAX_LIMIT);
    expect(parseDeviceListLimit(50)).toBe(50);
  });

  it("越界（0/101）→ EC-55 out_of_range", () => {
    for (const raw of ["0", "101", 0, 101]) {
      const error = (() => {
        try {
          parseDeviceListLimit(raw);
          return null;
        } catch (thrown) {
          return thrown as ORPCError<string, { field: string; reason: string }>;
        }
      })();

      expect(error).toBeInstanceOf(ORPCError);
      expect(error?.code).toBe("EC-55");
      expect(error?.data).toEqual({ field: "limit", reason: "out_of_range" });
    }
  });

  it("非整数文本 → EC-55 not_integer", () => {
    for (const raw of ["abc", "1.5", "", "-1"]) {
      const error = (() => {
        try {
          parseDeviceListLimit(raw);
          return null;
        } catch (thrown) {
          return thrown as ORPCError<string, { field: string; reason: string }>;
        }
      })();

      expect(error?.code).toBe("EC-55");
      expect(error?.data).toEqual({ field: "limit", reason: "not_integer" });
    }
  });
});
