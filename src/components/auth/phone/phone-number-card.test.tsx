/// <reference lib="dom" />

/**
 * PhoneNumberCard 测试。
 *
 * 覆盖：未绑定/已绑定展示、绑定流程（本地校验 → sendOtp → 验证码阶段）、
 * verify 调用（updatePhoneNumber=true）、错误码本地化、取消返回展示态。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as realAuthUi from "@better-auth-ui/react";
import { createRoot } from "react-dom/client";

const mockUseAuth = mock(() => ({ authClient: { phoneNumber: {} } }));
const mockUseSession = mock(() => ({ data: null as { user: unknown } | null }));

mock.module("@better-auth-ui/react", () => ({
  ...realAuthUi,
  useAuth: mockUseAuth,
  useSession: mockUseSession,
}));

/** mutation 句柄（每个用例可覆写实现） */
const sendOtpMutate = mock(async () => ({ message: "code sent" }));
const verifyMutate = mock(async () => ({ status: true }));
const sendOtpState = { isPending: false };
const verifyState = { isPending: false };

mock.module("@better-auth-ui/react/plugins/phone-number", () => ({
  useSendPhoneNumberOtp: () => ({ mutateAsync: sendOtpMutate, isPending: sendOtpState.isPending }),
  useVerifyPhoneNumber: () => ({ mutateAsync: verifyMutate, isPending: verifyState.isPending }),
}));

mock.module("next-intlayer", () => ({
  useIntlayer: () => ({
    title: "手机号",
    description: "绑定手机号后可接收安全通知",
    currentLabel: "当前手机号",
    notBound: "未绑定",
    verified: "已验证",
    unverified: "未验证",
    bindTitle: "绑定手机号",
    changeTitle: "更换手机号",
    phoneLabel: "手机号",
    phonePlaceholder: "请输入 11 位手机号",
    codeLabel: "验证码",
    codePlaceholder: "请输入 6 位验证码",
    sendCode: "发送验证码",
    sending: "发送中…",
    resend: "重新发送",
    verify: "确认绑定",
    verifying: "提交中…",
    cancel: "取消",
    changePhone: "更换",
    codeSent: "验证码已发送，请查看短信",
    bound: "手机号绑定成功",
    errInvalidPhone: "请输入正确的 11 位手机号",
    errInvalidCode: "验证码不正确",
    errExpired: "验证码已过期，请重新获取",
    errTooManyAttempts: "尝试次数过多，请重新获取验证码",
    errPhoneExists: "该手机号已被其他账号绑定",
    errChannelUnavailable: "短信通道暂不可用，请联系管理员",
    errGeneric: "操作失败，请稍后重试",
  }),
}));

const { PhoneNumberCard } = await import("./phone-number-card");

/** 挂载组件到独立容器 */
function mount() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(PhoneNumberCard));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

/** 触发输入框 change（React 受控输入） */
function typeInto(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** 找到指定文本的按钮 */
function buttonByText(container: HTMLElement, text: string): HTMLButtonElement | undefined {
  return Array.from(container.querySelectorAll("button")).find((button) => button.textContent?.includes(text));
}

/** 找到输入框（按 id） */
function inputById(container: HTMLElement, id: string): HTMLInputElement {
  const element = container.querySelector(`#${id}`);
  if (!(element instanceof HTMLInputElement)) throw new Error(`input #${id} not found`);
  return element;
}

beforeEach(() => {
  sendOtpMutate.mockReset();
  sendOtpMutate.mockResolvedValue({ message: "code sent" });
  verifyMutate.mockReset();
  verifyMutate.mockResolvedValue({ status: true });
  sendOtpState.isPending = false;
  verifyState.isPending = false;
  mockUseSession.mockImplementation(() => ({ data: null }));
});

describe("展示态", () => {
  it("未绑定时展示「未绑定」与绑定按钮", () => {
    mockUseSession.mockImplementation(() => ({ data: { user: {} } }));
    const { container, unmount } = mount();
    expect(container.textContent).toContain("未绑定");
    expect(container.textContent).toContain("未验证");
    expect(buttonByText(container, "绑定手机号")).toBeDefined();
    unmount();
  });

  it("已绑定 11 位号码时展示号码与已验证标记，并提供更换入口", () => {
    mockUseSession.mockImplementation(() => ({
      data: { user: { phoneNumber: "18228523819" } },
    }));
    const { container, unmount } = mount();
    expect(container.textContent).toContain("18228523819");
    expect(buttonByText(container, "更换")).toBeDefined();
    unmount();
  });

  it("服务端带 +86 前缀的号码在展示时归一为 11 位", () => {
    mockUseSession.mockImplementation(() => ({
      data: { user: { phoneNumber: "+8618228523819" } },
    }));
    const { container, unmount } = mount();
    expect(container.textContent).toContain("18228523819");
    expect(container.textContent).not.toContain("+86");
    unmount();
  });
});

describe("绑定流程", () => {
  it("合法号码 → 调用 sendOtp 并进入验证码阶段（含冷却提示）", async () => {
    mockUseSession.mockImplementation(() => ({ data: { user: {} } }));
    const { container, unmount } = mount();

    act(() => buttonByText(container, "绑定手机号")?.click());
    typeInto(inputById(container, "phone-number-input"), "18228523819");

    await act(async () => {
      container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(sendOtpMutate).toHaveBeenCalledWith({ phoneNumber: "18228523819" });
    expect(container.textContent).toContain("验证码已发送");
    expect(inputById(container, "phone-code-input")).toBeDefined();
    // 冷却中文案带剩余秒数
    expect(container.textContent).toContain("重新发送");
    unmount();
  });

  it("非法号码 → 本地拦截，不调用 sendOtp", async () => {
    mockUseSession.mockImplementation(() => ({ data: { user: {} } }));
    const { container, unmount } = mount();

    act(() => buttonByText(container, "绑定手机号")?.click());
    typeInto(inputById(container, "phone-number-input"), "12345");

    await act(async () => {
      container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(sendOtpMutate).not.toHaveBeenCalled();
    expect(container.textContent).toContain("请输入正确的 11 位手机号");
    unmount();
  });

  it("发送失败（BetterFetchError 错误码）→ 本地化错误文案", async () => {
    mockUseSession.mockImplementation(() => ({ data: { user: {} } }));
    sendOtpMutate.mockRejectedValue({ error: { code: "SEND_OTP_NOT_IMPLEMENTED" } });
    const { container, unmount } = mount();

    act(() => buttonByText(container, "绑定手机号")?.click());
    typeInto(inputById(container, "phone-number-input"), "18228523819");
    await act(async () => {
      container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(container.textContent).toContain("短信通道暂不可用");
    unmount();
  });

  it("验证码正确 → verify(updatePhoneNumber=true)，回到展示态并提示成功", async () => {
    mockUseSession.mockImplementation(() => ({ data: { user: {} } }));
    const { container, unmount } = mount();

    act(() => buttonByText(container, "绑定手机号")?.click());
    typeInto(inputById(container, "phone-number-input"), "18228523819");
    await act(async () => {
      container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    typeInto(inputById(container, "phone-code-input"), "123456");
    await act(async () => {
      container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(verifyMutate).toHaveBeenCalledWith({
      phoneNumber: "18228523819",
      code: "123456",
      updatePhoneNumber: true,
    });
    expect(container.textContent).toContain("手机号绑定成功");
    unmount();
  });

  it("验证码错误码 INVALID_OTP → 本地化错误文案", async () => {
    mockUseSession.mockImplementation(() => ({ data: { user: {} } }));
    verifyMutate.mockRejectedValue({ error: { code: "INVALID_OTP" } });
    const { container, unmount } = mount();

    act(() => buttonByText(container, "绑定手机号")?.click());
    typeInto(inputById(container, "phone-number-input"), "18228523819");
    await act(async () => {
      container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    typeInto(inputById(container, "phone-code-input"), "000000");
    await act(async () => {
      container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(container.textContent).toContain("验证码不正确");
    unmount();
  });

  it("取消 → 回到展示态（重新出现绑定按钮）", async () => {
    mockUseSession.mockImplementation(() => ({ data: { user: {} } }));
    const { container, unmount } = mount();

    act(() => buttonByText(container, "绑定手机号")?.click());
    expect(container.querySelector("form")).not.toBeNull();

    await act(async () => {
      buttonByText(container, "取消")?.click();
    });

    expect(container.querySelector("form")).toBeNull();
    expect(buttonByText(container, "绑定手机号")).toBeDefined();
    unmount();
  });
});
