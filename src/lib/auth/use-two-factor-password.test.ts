/// <reference lib="dom" />

/**
 * useTwoFactorPasswordRequirement 测试。
 *
 * 用户故事：作为启用了双因素管理的用户，系统在索要账户密码前会检查已绑定账户：
 * 仅当存在密码凭据账户（providerId === "credential"）或账户列表尚未加载完成时才要求密码，
 * 避免对纯 passkey 用户索要不存在的密码，也避免列表加载期间提交空密码体导致请求失败。
 *
 * 契约：
 * - 未开启 allowPasswordless → 始终要求密码，isPending=false
 * - 开启 allowPasswordless 且账户列表加载中 → isPending=true 且要求密码
 * - 开启 allowPasswordless 且存在 credential 账户 → 要求密码
 * - 开启 allowPasswordless 且无 credential 账户（passkey-only / 空列表）→ 不要求密码
 * - hooks 调用参数：useAuth 的 authClient 透传给 useListAccounts，useAuthPlugin 收到 twoFactorPlugin
 *
 * @remarks 被测模块在编译期依赖 @better-auth-ui/react 与 ./two-factor-plugin，
 * 测试须在静态 import 前注册 mock.module（模块加载边界），故用动态 import 加载被测模块。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const mockAuthClient = { id: "auth-client" };

const mockUseAuth = mock(() => ({ authClient: mockAuthClient }));
const mockUseAuthPlugin = mock(() => ({ allowPasswordless: false }));
const mockUseListAccounts = mock(() => ({ data: [], isPending: false }));

// 必须在静态 import 被测模块前生效
mock.module("@better-auth-ui/react", () => ({
  useAuth: mockUseAuth,
  useAuthPlugin: mockUseAuthPlugin,
  useListAccounts: mockUseListAccounts,
}));

mock.module("./two-factor-plugin", () => ({
  twoFactorPlugin: { id: "twoFactor" },
}));

const { useTwoFactorPasswordRequirement } = await import("./use-two-factor-password");

// ---- 每测状态控制 ----
let allowPasswordless = false;
let accountsData: Array<{ providerId: string }> = [];
let accountsPending = false;

mockUseAuthPlugin.mockImplementation(() => ({ allowPasswordless }));
mockUseListAccounts.mockImplementation(() => ({
  data: accountsData,
  isPending: accountsPending,
}));

function renderHook<T>(use: () => T) {
  let latest: T;
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  function Harness() {
    latest = use();
    return null;
  }
  act(() => {
    root.render(React.createElement(Harness));
  });
  return {
    get result() {
      return latest;
    },
    unmount() {
      act(() => {
        root.unmount();
      });
      document.body.removeChild(container);
    },
  };
}

beforeEach(() => {
  allowPasswordless = false;
  accountsData = [];
  accountsPending = false;
  mockUseAuth.mockClear();
  mockUseAuthPlugin.mockClear();
  mockUseListAccounts.mockClear();
});

describe("useTwoFactorPasswordRequirement", () => {
  it("allowPasswordless=false → 始终要求密码，isPending=false", () => {
    const hook = renderHook(() => useTwoFactorPasswordRequirement());
    expect(hook.result.requiresPassword).toBe(true);
    expect(hook.result.isPending).toBe(false);
    hook.unmount();
  });

  it("allowPasswordless=true 且列表加载中 → isPending=true 且要求密码", () => {
    allowPasswordless = true;
    accountsPending = true;
    const hook = renderHook(() => useTwoFactorPasswordRequirement());
    expect(hook.result.isPending).toBe(true);
    expect(hook.result.requiresPassword).toBe(true);
    hook.unmount();
  });

  it("allowPasswordless=true 且存在 credential 账户 → 要求密码", () => {
    allowPasswordless = true;
    accountsData = [{ providerId: "credential" }];
    const hook = renderHook(() => useTwoFactorPasswordRequirement());
    expect(hook.result.requiresPassword).toBe(true);
    expect(hook.result.isPending).toBe(false);
    hook.unmount();
  });

  it("allowPasswordless=true 且仅有非 credential 账户（passkey-only）→ 不要求密码", () => {
    allowPasswordless = true;
    accountsData = [{ providerId: "passkey" }, { providerId: "github" }];
    const hook = renderHook(() => useTwoFactorPasswordRequirement());
    expect(hook.result.requiresPassword).toBe(false);
    expect(hook.result.isPending).toBe(false);
    hook.unmount();
  });

  it("allowPasswordless=true 且账户列表为空 → 不要求密码", () => {
    allowPasswordless = true;
    accountsData = [];
    const hook = renderHook(() => useTwoFactorPasswordRequirement());
    expect(hook.result.requiresPassword).toBe(false);
    hook.unmount();
  });

  it("hooks 调用参数：authClient 透传给 useListAccounts，useAuthPlugin 收到 twoFactor 插件（core 对象，按 id 匹配）", () => {
    renderHook(() => useTwoFactorPasswordRequirement());
    expect(mockUseListAccounts).toHaveBeenCalledWith(mockAuthClient);
    expect(mockUseAuthPlugin.mock.calls[0]?.[0]?.id).toBe("twoFactor");
  });
});
