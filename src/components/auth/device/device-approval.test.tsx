/// <reference lib="dom" />

/**
 * DeviceApproval 审批组件状态机测试。
 *
 * 覆盖：
 * - `?user_code=` 预填归一化（去分隔符 / 大写 / 截断）；
 * - 提交 → `GET /device`（`{ query: { user_code } }`）并展示 client_id / scope / 状态；
 * - approve / deny 携带 `{ userCode }` 并进入终态；
 * - 服务端错误码本地化（过期 / 已处理）；
 * - 未登录 → 登录引导与登录链接；
 * - 已认领且已批准 → 直接进入终态。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  /* 已在 test-setup.ts 注册 */
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as realAuthUi from "@better-auth-ui/react";
import * as realDeviceHooks from "@better-auth-ui/react/plugins/device-authorization";
import { createRoot } from "react-dom/client";

const mockVerify = mock((): Promise<Record<string, unknown>> => Promise.resolve({}));
const mockApprove = mock((): Promise<Record<string, unknown>> => Promise.resolve({ success: true }));
const mockDeny = mock((): Promise<Record<string, unknown>> => Promise.resolve({ success: true }));
let signedIn = true;

const COPY: Record<string, string> = {
  loginRequiredTitle: "请先登录",
  loginRequiredDescription: "批准设备前需要先登录你的账号。",
  clientIdLabel: "客户端",
  clientIdUnknown: "未提供",
  scopeLabel: "授权范围",
  scopeEmpty: "默认权限",
  statusLabel: "状态",
  statusPending: "待审批",
  expiredCode: "验证码已过期，请在设备上重新发起授权。",
  alreadyProcessed: "该验证码已被处理，请在设备上重新发起授权。",
  notAuthorized: "你无权处理该验证码，请确认当前登录账号。",
  verifyCodeFailed: "验证码校验失败，请稍后重试。",
  approveFailed: "批准失败，请稍后重试。",
  denyFailed: "拒绝失败，请稍后重试。",
};

const DEVICE_LOC = {
  deviceAuthorization: "设备授权",
  deviceAuthorizationDescription: "输入设备上显示的验证码。",
  deviceCode: "设备验证码",
  invalidDeviceCode: "验证码无效或已过期。",
  continue: "继续",
  approveDevice: "批准设备",
  approveDeviceDescription: "有设备请求访问你的账号。",
  signedInAs: "当前登录",
  approve: "批准",
  deny: "拒绝",
  deviceApproved: "设备已批准",
  deviceApprovedDescription: "该设备现在可以访问你的账号。",
  deviceDenied: "设备已拒绝",
  deviceDeniedDescription: "该设备未获得访问你账号的权限。",
  returnToApplication: "返回应用",
};

mock.module("next-intlayer", () => ({ useIntlayer: () => COPY }));

mock.module("@better-auth-ui/react", () => ({
  ...realAuthUi,
  useAuth: () => ({
    authClient: {},
    basePaths: { auth: "/auth" },
    viewPaths: { auth: { signIn: "sign-in" } },
    localization: { auth: { signIn: "Sign in" } },
    Link: (props: { href: string; children?: React.ReactNode }) =>
      React.createElement("a", { href: props.href }, props.children),
  }),
  useAuthPlugin: () => ({ localization: DEVICE_LOC }),
  useSession: () =>
    signedIn ? { data: { user: { email: "user@example.com" } }, isPending: false } : { data: null, isPending: false },
}));

mock.module("@better-auth-ui/react/plugins/device-authorization", () => ({
  ...realDeviceHooks,
  useVerifyDeviceCode: () => ({ mutateAsync: mockVerify, isPending: false }),
  useApproveDevice: () => ({ mutateAsync: mockApprove, isPending: false }),
  useDenyDevice: () => ({ mutateAsync: mockDeny, isPending: false }),
}));

mock.module("@/lib/auth/device-authorization-plugin", () => ({
  deviceAuthorizationPlugin: { id: "deviceAuthorization" },
}));

const { DeviceApproval } = await import("./device-approval");

function renderDevice(initialUserCode?: string) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(DeviceApproval, { initialUserCode }));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

async function submitForm(container: HTMLElement) {
  const form = container.querySelector("form");
  if (!form) throw new Error("未找到短码表单");
  await act(async () => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}

async function clickButton(container: HTMLElement, text: string) {
  const buttons = Array.from(container.querySelectorAll("button"));
  const button = buttons.find((node) => node.textContent?.includes(text));
  if (!button) throw new Error(`未找到按钮: ${text}`);
  await act(async () => {
    button.click();
  });
}

beforeEach(() => {
  signedIn = true;
  mockVerify.mockReset();
  mockApprove.mockReset();
  mockDeny.mockReset();
  mockVerify.mockResolvedValue({
    user_code: "ABCD2345",
    status: "pending",
    client_id: "cli-1",
    scope: "openid profile",
  });
  mockApprove.mockResolvedValue({ success: true });
  mockDeny.mockResolvedValue({ success: true });
  document.body.innerHTML = "";
});

describe("DeviceApproval", () => {
  it("预填 ?user_code= 并归一化（去分隔符 / 大写）", () => {
    const { container, unmount } = renderDevice("abcd-2345");
    expect(container.textContent).toContain("设备授权");
    const input = container.querySelector<HTMLInputElement>("#device-user-code");
    expect(input?.value).toBe("ABCD2345");
    unmount();
  });

  it("提交后调用 GET /device 并展示 client_id / scope / 待审批状态", async () => {
    const { container, unmount } = renderDevice("ABCD2345");
    await submitForm(container);
    expect(mockVerify).toHaveBeenCalledWith({ query: { user_code: "ABCD2345" } });
    expect(container.textContent).toContain("cli-1");
    expect(container.textContent).toContain("openid profile");
    expect(container.textContent).toContain("待审批");
    expect(container.textContent).toContain("user@example.com");
    unmount();
  });

  it("批准：携带 userCode 并进入已批准终态", async () => {
    const { container, unmount } = renderDevice("ABCD2345");
    await submitForm(container);
    await clickButton(container, "批准");
    expect(mockApprove).toHaveBeenCalledWith({ userCode: "ABCD2345" });
    expect(container.textContent).toContain("设备已批准");
    unmount();
  });

  it("拒绝：携带 userCode 并进入已拒绝终态", async () => {
    const { container, unmount } = renderDevice("ABCD2345");
    await submitForm(container);
    await clickButton(container, "拒绝");
    expect(mockDeny).toHaveBeenCalledWith({ userCode: "ABCD2345" });
    expect(container.textContent).toContain("设备已拒绝");
    unmount();
  });

  it("校验失败（expired_token）→ 本地化过期文案", async () => {
    mockVerify.mockRejectedValueOnce({ error: { error: "expired_token" } });
    const { container, unmount } = renderDevice("ABCD2345");
    await submitForm(container);
    expect(container.textContent).toContain("验证码已过期");
    unmount();
  });

  it("批准失败（invalid_request）→ 已处理文案", async () => {
    const { container, unmount } = renderDevice("ABCD2345");
    await submitForm(container);
    mockApprove.mockRejectedValueOnce({ error: { error: "invalid_request" } });
    await clickButton(container, "批准");
    expect(container.textContent).toContain("已被处理");
    unmount();
  });

  it("已认领且 status=approved → 直接进入终态（不展示审批按钮）", async () => {
    mockVerify.mockResolvedValueOnce({
      user_code: "ABCD2345",
      status: "approved",
      client_id: "cli-1",
      scope: "openid",
    });
    const { container, unmount } = renderDevice("ABCD2345");
    await submitForm(container);
    expect(container.textContent).toContain("设备已批准");
    expect(container.textContent).not.toContain("待审批");
    unmount();
  });

  it("未登录 → 登录引导与登录链接", () => {
    signedIn = false;
    const { container, unmount } = renderDevice("ABCD2345");
    expect(container.textContent).toContain("请先登录");
    expect(container.querySelector('a[href="/auth/sign-in"]')).not.toBeNull();
    unmount();
  });

  it("短码未满长度时继续按钮禁用，满长度后可点", async () => {
    const { container, unmount } = renderDevice();
    const input = container.querySelector<HTMLInputElement>("#device-user-code");
    const button = Array.from(container.querySelectorAll("button")).find((node) => node.textContent?.includes("继续"));
    if (!input || !button) throw new Error("未找到短码表单元素");
    expect(button.disabled).toBe(true);

    const setValue = async (value: string) => {
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        setter?.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };

    await setValue("ABCD");
    expect(button.disabled).toBe(true);

    await setValue("ABCD2345");
    expect(button.disabled).toBe(false);
    unmount();
  });
});
