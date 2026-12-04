/**
 * two-factor-methods 工具测试（src/lib/auth/two-factor-methods.ts）
 *
 * - isTwoFactorRedirect：识别 Better Auth 二步验证重定向载荷
 * - parseTwoFactorMethods：方法名白名单收敛（totp/otp）
 * - store/read/clearTwoFactorMethods：sessionStorage 读写与降级
 */
import { describe, it, expect, beforeEach } from "bun:test";

import {
  clearTwoFactorMethods,
  isTwoFactorRedirect,
  parseTwoFactorMethods,
  readTwoFactorMethods,
  storeTwoFactorMethods,
  TWO_FACTOR_METHODS_STORAGE_KEY,
} from "./two-factor-methods";

beforeEach(() => {
  sessionStorage.clear();
});

describe("isTwoFactorRedirect（重定向载荷识别）", () => {
  it("twoFactorRedirect === true 时识别为重定向", () => {
    expect(isTwoFactorRedirect({ twoFactorRedirect: true })).toBe(true);
    expect(isTwoFactorRedirect({ twoFactorRedirect: true, twoFactorMethods: ["totp"] })).toBe(true);
  });

  it("非重定向载荷返回 false", () => {
    expect(isTwoFactorRedirect({})).toBe(false);
    expect(isTwoFactorRedirect({ twoFactorRedirect: false })).toBe(false);
    expect(isTwoFactorRedirect({ twoFactorRedirect: "true" })).toBe(false);
    expect(isTwoFactorRedirect(null)).toBe(false);
    expect(isTwoFactorRedirect(undefined)).toBe(false);
    expect(isTwoFactorRedirect("data")).toBe(false);
  });
});

describe("parseTwoFactorMethods（方法名收敛）", () => {
  it("白名单方法原样返回", () => {
    expect(parseTwoFactorMethods(["totp", "otp"])).toEqual(["totp", "otp"]);
    expect(parseTwoFactorMethods(["totp"])).toEqual(["totp"]);
  });

  it("未知方法被过滤", () => {
    expect(parseTwoFactorMethods(["totp", "sms", "email"])).toEqual(["totp"]);
    expect(parseTwoFactorMethods(["unknown"])).toEqual([]);
  });

  it("非数组输入返回空数组", () => {
    expect(parseTwoFactorMethods(undefined)).toEqual([]);
    expect(parseTwoFactorMethods(null)).toEqual([]);
    expect(parseTwoFactorMethods("totp")).toEqual([]);
  });
});

describe("store/readTwoFactorMethods（sessionStorage 持久化）", () => {
  it("store 后 read 返回相同的方法子集（不注入启用面时保留服务端响应）", () => {
    storeTwoFactorMethods(["totp", "otp", "sms"]);
    expect(readTwoFactorMethods(["totp", "otp"])).toEqual(["totp", "otp"]);
  });

  it("服务端启用面为 totp 时，已存储的 otp 不再出现在挑战页（A-33）", () => {
    storeTwoFactorMethods(["totp", "otp"]);
    expect(readTwoFactorMethods()).toEqual(["totp"]);
  });

  it("未存储时回退为服务端启用方法（A-33：本轮仅 totp，不再暴露邮件码死通道）", () => {
    expect(readTwoFactorMethods()).toEqual(["totp"]);
  });

  it("provider 注入 enabledMethods 时回退跟随服务端（A-33 能力驱动）", () => {
    expect(readTwoFactorMethods(["totp"])).toEqual(["totp"]);
  });

  it("已存储方法与启用方法取交集（服务端未启用 otp 时不得出现邮件码）", () => {
    storeTwoFactorMethods(["totp", "otp"]);
    expect(readTwoFactorMethods(["totp"])).toEqual(["totp"]);
  });

  it("已存储方法与启用方法无交集时跟随服务端已告知方法（OTP-only 不再渲染无 TOTP secret 的死通道）", () => {
    storeTwoFactorMethods(["otp"]);
    expect(readTwoFactorMethods(["totp"])).toEqual(["otp"]);
  });

  it("启用方法为空数组时按缺省 totp 处理（能力未注入的保守面）", () => {
    storeTwoFactorMethods(["totp", "otp"]);
    expect(readTwoFactorMethods([])).toEqual(["totp"]);
  });

  it("存储的 key 为固定常量且值为 JSON 数组", () => {
    storeTwoFactorMethods(["totp"]);
    expect(sessionStorage.getItem(TWO_FACTOR_METHODS_STORAGE_KEY)).toBe('["totp"]');
  });

  it("存储为空数组时回退服务端启用方法（A-33）", () => {
    storeTwoFactorMethods(["unknown"]);
    expect(readTwoFactorMethods()).toEqual(["totp"]);
  });

  it("clear 后回退服务端启用方法（A-33）", () => {
    storeTwoFactorMethods(["totp"]);
    clearTwoFactorMethods();
    expect(sessionStorage.getItem(TWO_FACTOR_METHODS_STORAGE_KEY)).toBeNull();
    expect(readTwoFactorMethods()).toEqual(["totp"]);
  });

  it("sessionStorage 抛错时静默降级（不阻断）", () => {
    const original = sessionStorage.setItem;
    // @ts-expect-error - 测试存储不可用场景
    sessionStorage.setItem = () => {
      throw new Error("QuotaExceeded");
    };
    expect(() => storeTwoFactorMethods(["totp"])).not.toThrow();
    // @ts-expect-error - 恢复原实现
    sessionStorage.setItem = original;
  });
});

describe("存储异常与损坏数据降级", () => {
  it("存储的 JSON 损坏时回退服务端启用方法（A-33）", () => {
    sessionStorage.setItem(TWO_FACTOR_METHODS_STORAGE_KEY, "not-json");
    expect(readTwoFactorMethods()).toEqual(["totp"]);
  });

  it("removeItem 抛错时 clear 静默降级", () => {
    const original = sessionStorage.removeItem;
    // @ts-expect-error - 测试存储不可用场景
    sessionStorage.removeItem = () => {
      throw new Error("denied");
    };
    expect(() => clearTwoFactorMethods()).not.toThrow();
    // @ts-expect-error - 恢复原实现
    sessionStorage.removeItem = original;
  });

  it("SSR 无 sessionStorage 时读写清除均不抛错", () => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
    Object.defineProperty(globalThis, "sessionStorage", { value: undefined, configurable: true });
    try {
      expect(() => storeTwoFactorMethods(["totp"])).not.toThrow();
      expect(readTwoFactorMethods()).toEqual(["totp"]);
      expect(readTwoFactorMethods(["totp"])).toEqual(["totp"]);
      expect(() => clearTwoFactorMethods()).not.toThrow();
    } finally {
      if (descriptor) Object.defineProperty(globalThis, "sessionStorage", descriptor);
    }
  });
});
