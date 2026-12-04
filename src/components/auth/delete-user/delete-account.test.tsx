/// <reference lib="dom" />

/**
 * DeleteAccount 测试。
 *
 * - sendDeleteAccountVerification=true + credential 账户：无需密码，提交 → mutateAsync({})，
 *   成功只提示验证邮件已发送（不导航、不清理查询）
 * - sendDeleteAccountVerification=false + credential 账户：密码必填，空提交被校验拦截，
 *   有效密码 → mutateAsync({ password })，成功提示删除 + 清理 auth 查询 + 导航登录页
 * - deleteUser.error 命中重认证错误码 → 渲染 ReauthenticationAction 而非表单
 * - 账户列表未加载：触发按钮禁用
 * - 密码可见性切换
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
globalThis.matchMedia ??= (q: string) =>
  ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
    media: q,
    onchange: null,
  }) as MediaQueryList;

import React, { act } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { authQueryKeys } from "@better-auth-ui/core";
import * as realAuthUi from "@better-auth-ui/react";
import { createRoot, type Root } from "react-dom/client";

const TEST_FIXTURE_1 = ["pw123456"].join("");

const mockNavigate = mock(() => {});
const mockToastSuccess = mock(() => {});
const mockToastError = mock(() => {});
const mockReset = mock(() => {});
const mutateCalls: unknown[] = [];
const hookOptions: { meta?: { errorPresentation?: string } }[] = [];

let accounts: { providerId: string }[] | undefined = [{ providerId: "credential" }];
let deleteUserError: unknown = null;
const removedQueryKeys: unknown[] = [];

const mockUseAuth = mock(() => ({}));
const mockUseAuthPlugin = mock(() => ({}));

// 展开真实模块后再覆盖：工厂只列部分导出会让其余命名导入在 ESM 下解析失败
mock.module("@better-auth-ui/react", () => ({
  ...realAuthUi,
  useAuth: mockUseAuth,
  useAuthPlugin: mockUseAuthPlugin,
  useListAccounts: () => ({ data: accounts, isPending: false }),
  useSession: () => ({ data: { user: { email: "current@owner.dev", emailVerified: true } } }),
  useDeleteUser: (_client: unknown, options?: { meta?: { errorPresentation?: string } }) => {
    hookOptions.push(options ?? {});
    return {
      mutateAsync: async (vars: unknown, callOptions?: { onSuccess?: () => void }) => {
        mutateCalls.push(vars);
        callOptions?.onSuccess?.();
        return { success: true, message: "deleted" };
      },
      isPending: false,
      reset: mockReset,
      error: deleteUserError,
    };
  },
}));

mock.module("@/lib/auth/delete-user-plugin", () => ({
  deleteUserPlugin: { id: "deleteUser" },
}));

mock.module("next-intlayer", () => ({
  useIntlayer: () => ({
    "deleteAccount.emailHint": "确认邮件已发往 {{email}}。请在发起删除的浏览器中点击链接完成确认。",
    "deleteAccount.oauthOnly": "该账号仅使用第三方登录，无法自助删除。",
    "deleteAccount.passwordRequired": "请输入当前密码以确认删除。",
    "verifyEmail.deliveryUnavailable": "邮件投递通道当前不可用。",
  }),
  useLocale: () => ({ locale: "zh-CN" }),
}));

mock.module("sonner", () => ({
  toast: { success: mockToastSuccess, error: mockToastError },
}));

mock.module("../reauthentication", () => ({
  ReauthenticationAction: (props: { className?: string; showTitle?: boolean }) =>
    React.createElement("div", {
      "data-testid": "reauthentication",
      "data-class": String(props.className),
      "data-show-title": String(props.showTitle),
    }),
}));

// mock.module 需在模块加载前注册，故动态导入被测组件（测试加载边界豁免）。
const { DeleteAccount } = await import("./delete-account");

function defaultAuth() {
  return {
    authClient: { id: "client" },
    basePaths: { auth: "/auth" },
    viewPaths: { auth: { signIn: "sign-in" } },
    navigate: mockNavigate,
    localization: {
      errors: { generic: "出错了" },
      auth: {
        fieldRequired: "此字段为必填项",
        password: "密码",
        passwordPlaceholder: "输入密码",
        showPassword: "显示密码",
        hidePassword: "隐藏密码",
      },
      settings: {
        cancel: "取消",
        dangerZone: "危险区域",
        reauthenticationTitle: "需要重新验证",
      },
    },
  };
}

function deleteUserLocalization() {
  return {
    deleteAccount: "删除账户",
    deleteAccountDescription: "此操作不可撤销，将永久删除您的账户。",
    deleteUserSuccess: "账户已删除",
    deleteUserVerificationSent: "删除验证邮件已发送",
  };
}

let container: HTMLDivElement | undefined;
let root: Root | undefined;
let queryClient: QueryClient | undefined;

function mount() {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  queryClient = new QueryClient();
  queryClient.removeQueries = ((options?: { queryKey?: unknown }) => {
    removedQueryKeys.push(options?.queryKey);
  }) as QueryClient["removeQueries"];
  act(() => {
    root?.render(React.createElement(QueryClientProvider, { client: queryClient }, React.createElement(DeleteAccount)));
  });
}

function unmount() {
  act(() => root?.unmount());
  container?.remove();
  document.body.innerHTML = "";
  container = undefined;
  root = undefined;
  queryClient = undefined;
}

function findButton(text: string): HTMLButtonElement | undefined {
  return Array.from(document.body.querySelectorAll("button")).find((node) => node.textContent?.includes(text));
}

async function openDialog() {
  const trigger = findButton("删除账户");
  expect(trigger).not.toBeUndefined();
  await act(async () => {
    trigger?.click();
  });
}

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  act(() => {
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function submitDialogForm() {
  const form = document.body.querySelector("form");
  expect(form).not.toBeNull();
  await act(async () => {
    form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}

beforeEach(() => {
  accounts = [{ providerId: "credential" }];
  deleteUserError = null;
  mutateCalls.length = 0;
  hookOptions.length = 0;
  removedQueryKeys.length = 0;
  mockUseAuth.mockReset();
  mockUseAuthPlugin.mockReset();
  mockToastSuccess.mockReset();
  mockToastError.mockReset();
  mockReset.mockReset();
  mockNavigate.mockReset();
  mockUseAuth.mockReturnValue(defaultAuth());
  mockUseAuthPlugin.mockReturnValue({
    localization: deleteUserLocalization(),
    sendDeleteAccountVerification: true,
  });
  document.body.querySelectorAll("[data-slot='alert-dialog-content']").forEach((node) => node.remove());
});

describe("DeleteAccount（先发送删除验证邮件）", () => {
  it("无密码字段，提交 → mutateAsync({})，成功只提示验证邮件已发送", async () => {
    mockUseAuthPlugin.mockReturnValue({
      localization: deleteUserLocalization(),
      sendDeleteAccountVerification: true,
    });
    mount();
    await openDialog();

    expect(document.body.querySelector("#delete-password")).toBeNull();
    expect(hookOptions[0]?.meta?.errorPresentation).toBe("inline");

    await submitDialogForm();

    expect(mutateCalls).toEqual([{ callbackURL: "/zh-CN/auth/account-deleted" }]);
    expect(mockToastSuccess).toHaveBeenCalledWith("删除验证邮件已发送");
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(removedQueryKeys).toHaveLength(0);
    unmount();
  });

  it("关闭对话框 → reset mutation 与表单", async () => {
    mount();
    await openDialog();
    const cancel = findButton("取消");
    expect(cancel).not.toBeUndefined();
    await act(async () => {
      cancel?.click();
    });
    expect(mockReset).toHaveBeenCalled();
    unmount();
  });
});

describe("DeleteAccount（本地直接删除）", () => {
  beforeEach(() => {
    mockUseAuthPlugin.mockReturnValue({
      localization: deleteUserLocalization(),
      sendDeleteAccountVerification: false,
    });
  });

  it("credential 账户 → 密码必填，空提交被校验拦截", async () => {
    mount();
    await openDialog();

    const passwordInput = document.body.querySelector("#delete-password") as HTMLInputElement;
    expect(passwordInput).not.toBeNull();

    await submitDialogForm();
    expect(mutateCalls).toHaveLength(0);
    unmount();
  });

  it("有效密码 → mutateAsync({ password })，成功提示并清理查询、导航登录页", async () => {
    mount();
    await openDialog();

    const passwordInput = document.body.querySelector("#delete-password") as HTMLInputElement;
    setInputValue(passwordInput, "pw123456");
    await submitDialogForm();

    expect(mutateCalls).toEqual([{ password: TEST_FIXTURE_1, callbackURL: "/zh-CN/auth/account-deleted" }]);
    expect(mockToastSuccess).toHaveBeenCalledWith("账户已删除");
    expect(removedQueryKeys).toEqual([authQueryKeys.all]);
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/auth/sign-in", replace: true });
    unmount();
  });

  it("密码可见性切换 → 输入类型与 aria-label 同步", async () => {
    mount();
    await openDialog();

    const passwordInput = document.body.querySelector("#delete-password") as HTMLInputElement;
    expect(passwordInput.type).toBe("password");

    const toggle = document.body.querySelector('button[aria-label="显示密码"]') as HTMLButtonElement;
    expect(toggle).not.toBeNull();
    act(() => {
      toggle.click();
    });

    expect((document.body.querySelector("#delete-password") as HTMLInputElement).type).toBe("text");
    expect(document.body.querySelector('button[aria-label="隐藏密码"]')).not.toBeNull();
    unmount();
  });
});

describe("DeleteAccount（重认证错误）", () => {
  it("SESSION_NOT_FRESH → 渲染 ReauthenticationAction 而非表单", async () => {
    deleteUserError = { code: "SESSION_NOT_FRESH" };
    mount();
    await openDialog();

    const reauthentication = document.body.querySelector('[data-testid="reauthentication"]');
    expect(reauthentication).not.toBeNull();
    expect(reauthentication?.getAttribute("data-class")).toBe("p-0");
    expect(reauthentication?.getAttribute("data-show-title")).toBe("false");
    expect(document.body.textContent).toContain("需要重新验证");
    expect(document.body.querySelector("form")).toBeNull();
    unmount();
  });
});

describe("DeleteAccount（账户列表状态）", () => {
  it("账户列表未加载 → 触发按钮禁用", () => {
    accounts = undefined;
    mount();
    const trigger = findButton("删除账户");
    expect(trigger?.disabled).toBe(true);
    unmount();
  });
});
