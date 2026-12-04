/**
 * principal 策略集合与三通道解析（P0-08 骨架 + P1-03）。
 *
 * 验收（`tasks/plan.md` P1-03，C-11/C-15）：
 * - 无凭证 → 401 `EC-04` 语义（`unauthenticated`），APP 通道禁降级匿名；
 * - `suspended` → `device-state`（`data.hint=deviceState`）；
 * - `removed` 与不存在设备同响应 → 同一 `device-not-found` 失败语义；
 * - 设备查表超时 → `store-timeout` + `Retry-After`。
 */
import { describe, expect, it } from "bun:test";

import type { AuthUser } from "@/server/context";

import {
  ANONYMOUS_PRINCIPAL,
  allowedStrategies,
  resolvePrincipal,
  PrincipalAuthError,
  type AppDeviceResolution,
  type AppAccountResolution,
  type PrincipalResolvers,
} from "./principal";

const USER: AuthUser = {
  id: "user_1",
  email: "admin@example.com",
  name: "admin",
  role: "admin",
};

describe("allowedStrategies", () => {
  it("未声明 x-auth 默认仅 admin-session（fail-closed）", () => {
    expect(allowedStrategies(undefined)).toEqual(["admin-session"]);
    expect(allowedStrategies("")).toEqual(["admin-session"]);
    expect(allowedStrategies("unknown")).toEqual(["admin-session"]);
  });

  it("x-auth=none 仅公开；authenticated 与 admin-session 归一到管理会话", () => {
    expect(allowedStrategies("none")).toEqual(["none"]);
    expect(allowedStrategies("authenticated")).toEqual(["admin-session"]);
    expect(allowedStrategies("ADMIN-SESSION")).toEqual(["admin-session"]);
  });

  it("APP 通道声明映射到对应策略集合", () => {
    expect(allowedStrategies("app-account")).toEqual(["app-account"]);
    expect(allowedStrategies("app-device")).toEqual(["app-device"]);
    expect(allowedStrategies("APP-DEVICE")).toEqual(["app-device"]);
  });
});

describe("resolvePrincipal（admin-session / none）", () => {
  it("无声明且无 resolver 时一律匿名", async () => {
    expect(await resolvePrincipal(new Headers())).toEqual(ANONYMOUS_PRINCIPAL);
  });

  it("admin-session 声明 + resolver 成功返回主体；resolver 抛错降级匿名", async () => {
    const ok = await resolvePrincipal(new Headers(), "admin-session", { session: async () => USER });
    expect(ok).toEqual({ strategy: "admin-session", subjectId: "user_1", user: USER });

    const failed = await resolvePrincipal(new Headers(), undefined, {
      session: async () => {
        throw new Error("auth down");
      },
    });
    expect(failed).toEqual(ANONYMOUS_PRINCIPAL);
  });

  it("x-auth=none 不调用 resolver（公开端点不得被凭证污染）", async () => {
    let called = false;
    const result = await resolvePrincipal(new Headers(), "none", {
      session: async () => {
        called = true;
        return USER;
      },
    });
    expect(result).toEqual(ANONYMOUS_PRINCIPAL);
    expect(called).toBe(false);
  });
});

describe("resolvePrincipal（app-account）", () => {
  const account: AppAccountResolution = { userId: "u1", deviceId: null };

  it("解析成功返回 app-account 主体", async () => {
    const result = await resolvePrincipal(new Headers(), "app-account", {
      appAccount: async () => account,
    });
    expect(result).toEqual({
      strategy: "app-account",
      subjectId: "u1",
      user: null,
    });
  });

  it("无凭证（resolver 返 null）→ unauthenticated，禁降级匿名", async () => {
    await expect(
      resolvePrincipal(new Headers(), "app-account", { appAccount: async () => null }),
    ).rejects.toMatchObject({ name: "PrincipalAuthError", failure: "unauthenticated" });
  });

  it("resolver 抛错不得降级匿名（fail-closed 与管理面不同）", async () => {
    await expect(
      resolvePrincipal(new Headers(), "app-account", {
        appAccount: async () => {
          throw new Error("jwks down");
        },
      }),
    ).rejects.toBeInstanceOf(PrincipalAuthError);
  });
});

describe("resolvePrincipal（app-device）", () => {
  const device: AppDeviceResolution = {
    deviceId: "dev_1",
    accountId: "acc_1",
    consentEpoch: 2,
    status: "active",
  };

  it("active 设备返回 app-device 主体（含 consentEpoch 快照）", async () => {
    const result = await resolvePrincipal(new Headers(), "app-device", {
      appDevice: async () => device,
    });
    expect(result).toEqual({
      strategy: "app-device",
      subjectId: "dev_1",
      user: null,
      deviceId: "dev_1",
      accountId: "acc_1",
      consentEpoch: 2,
    });
  });

  it("suspended → device-state + hint=deviceState（AP-29）", async () => {
    const err = await resolvePrincipal(new Headers(), "app-device", {
      appDevice: async () => ({ ...device, status: "suspended" as const }),
    }).catch((error: unknown) => error as PrincipalAuthError);
    expect(err).toBeInstanceOf(PrincipalAuthError);
    expect(err.failure).toBe("device-state");
    expect(err.hint).toBe("deviceState");
  });

  it("端口抛 device-not-found（有凭证但查无/已移除）原样上抛；无凭证 → unauthenticated", async () => {
    const removed = await resolvePrincipal(new Headers(), "app-device", {
      appDevice: async () => {
        throw new PrincipalAuthError("device-not-found");
      },
    }).catch((error: unknown) => error as PrincipalAuthError);
    expect(removed).toBeInstanceOf(PrincipalAuthError);
    expect(removed.failure).toBe("device-not-found");
    expect(removed.hint).toBeUndefined();

    const anonymous = await resolvePrincipal(new Headers(), "app-device", {
      appDevice: async () => null,
    }).catch((error: unknown) => error as PrincipalAuthError);
    expect(anonymous.failure).toBe("unauthenticated");
    expect(anonymous.hint).toBeUndefined();
  });

  it("查表超时 → store-timeout + retryAfter（慢台账不挂起读路径）", async () => {
    const err = await resolvePrincipal(
      new Headers(),
      "app-device",
      {
        appDevice: () => new Promise<AppDeviceResolution | null>(() => {}),
      },
      5,
    ).catch((error: unknown) => error as PrincipalAuthError);
    expect(err).toBeInstanceOf(PrincipalAuthError);
    expect(err.failure).toBe("store-timeout");
    expect(err.retryAfter).toBeGreaterThan(0);
  });

  it("超时窗口内返回则正常放行（timer 清理）", async () => {
    const result = await resolvePrincipal(new Headers(), "app-device", { appDevice: async () => device }, 50);
    expect(result.strategy).toBe("app-device");
  });
});

describe("resolvePrincipal（声明×通道不相容）", () => {
  it("app-device 声明下注入 session resolver 不被调用", async () => {
    let called = false;
    const resolvers: PrincipalResolvers = {
      session: async () => {
        called = true;
        return USER;
      },
    };
    await expect(resolvePrincipal(new Headers(), "app-device", resolvers)).rejects.toBeInstanceOf(PrincipalAuthError);
    expect(called).toBe(false);
  });
});
