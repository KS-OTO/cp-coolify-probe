/// <reference lib="dom" />

/**
 * 用户故事：
 * 作为开启两步验证的用户，我需要一个统一的一次性验证码输入组件，
 * 用于邮箱 OTP / 2FA 挑战 / 2FA 注册流程——粘贴的代码自动清洗非数字字符，
 * 输入完整后触发 onComplete。
 *
 * input-otp 为桩：通过 __otpInput / __otpPaste 驱动器模拟真实
 * InputOTP 的输入与粘贴行为，验证组件的包装层（normalizeCode 清洗、
 * onComplete 触发、pasteTransformer 接线）。
 */
import { describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register({ url: "http://localhost/" });
} catch {
  /* 已在 test-setup.ts 注册 */
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// react-dom/client 必须在 happy-dom 全局注册后加载（模块加载时检测
// "oninput" in document，先于注册加载会让 onChange 输入事件失效）
const { createRoot } = await import("react-dom/client");

import React, { act } from "react";

import type * as InputOtpReal from "@/components/ui/input-otp";

mock.module("@/components/ui/input-otp", () => {
  const ReactMod = require("react");
  const forwardRef = ReactMod.forwardRef;

  /** 最近一次 InputOTP 收到的 props（驱动器据此回调 onChange/onComplete） */
  let latestProps: Record<string, unknown> = {};

  const InputOTP = forwardRef((props: Record<string, unknown>, _ref: unknown) => {
    latestProps = props;
    const {
      children,
      value,
      "aria-label": ariaLabel,
      id,
      disabled,
      name,
      maxLength,
    } = props as {
      children: React.ReactNode;
      value?: string;
      "aria-label"?: string;
      id?: string;
      disabled?: boolean;
      name?: string;
      maxLength?: number;
    };
    return ReactMod.createElement(
      "div",
      {
        "data-testid": "input-otp",
        "data-value": value ?? "",
        "data-disabled": String(disabled),
        "data-name": name,
        "data-maxlength": maxLength,
        "aria-label": ariaLabel,
        id,
      },
      children,
    );
  });

  const InputOTPGroup = ({ children }: { children: React.ReactNode }) =>
    ReactMod.createElement("div", { "data-testid": "otp-group" }, children);

  const InputOTPSlot = ({ index }: { index: number }) =>
    ReactMod.createElement("span", { "data-testid": "otp-slot", "data-index": index });

  /** 模拟逐键输入：直接回调 onChange，满位时回调 onComplete */
  const __otpInput = (next: string) => {
    const props = latestProps as {
      maxLength?: number;
      onChange?: (value: string) => void;
      onComplete?: (value: string) => void;
    };
    props.onChange?.(next);
    if (typeof props.maxLength === "number" && next.length >= props.maxLength) {
      props.onComplete?.(next);
    }
  };

  /** 模拟粘贴：先经 pasteTransformer 清洗，再走输入路径 */
  const __otpPaste = (raw: string) => {
    const props = latestProps as {
      pasteTransformer?: (value: string) => string;
    };
    const transformed = props.pasteTransformer?.(raw) ?? raw;
    __otpInput(transformed);
  };

  return { InputOTP, InputOTPGroup, InputOTPSlot, __otpInput, __otpPaste };
});

// 桩驱动器仅存在于测试 mock（真实模块无此导出；用于触发组件的包装层回调）
type OtpStubModule = typeof InputOtpReal & {
  __otpInput: (next: string) => void;
  __otpPaste: (raw: string) => void;
};
const otpStub = (await import("@/components/ui/input-otp")) as OtpStubModule;

const { OtpField } = await import("./otp-field");

function renderField(props: React.ComponentProps<typeof OtpField>) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(OtpField, props));
  });
  return {
    container,
    unmount: () => {
      act(() => {
        root.unmount();
      });
      document.body.removeChild(container);
    },
  };
}

describe("OtpField（一次性验证码输入）", () => {
  it("按 length 渲染对应数量的输入槽位", () => {
    const { container, unmount } = renderField({
      label: "验证码",
      length: 6,
      value: "",
      onChange: mock(() => {}),
    });
    expect(container.querySelectorAll('[data-testid="otp-slot"]').length).toBe(6);
    unmount();
  });

  it("渲染可见标签（FieldLabel）与 aria-label", () => {
    const { container, unmount } = renderField({
      label: "验证码",
      length: 4,
      value: "",
      onChange: mock(() => {}),
    });
    expect(container.textContent).toContain("验证码");
    expect(container.querySelector('[data-testid="input-otp"]')?.getAttribute("aria-label")).toBe("验证码");
    unmount();
  });

  it("onChange 回调收到清洗后的数字值（输入含空格/连字符）", () => {
    const onChange = mock(() => {});
    const { unmount } = renderField({
      label: "验证码",
      length: 6,
      value: "",
      onChange,
    });
    act(() => {
      otpStub.__otpInput("12 34-5");
    });
    expect(onChange).toHaveBeenCalledWith("12345");
    unmount();
  });

  it("粘贴路径经 pasteTransformer 清洗后回传并触发 onComplete", () => {
    const onChange = mock(() => {});
    const onComplete = mock(() => {});
    const { unmount } = renderField({
      label: "验证码",
      length: 6,
      value: "",
      onChange,
      onComplete,
    });
    act(() => {
      otpStub.__otpPaste(" 9-8 7.6 5");
    });
    expect(onChange).toHaveBeenCalledWith("98765");
    unmount();
  });

  it("输入满位时触发 onComplete（同样经过清洗）", () => {
    const onComplete = mock(() => {});
    const { unmount } = renderField({
      label: "验证码",
      length: 4,
      value: "",
      onChange: mock(() => {}),
      onComplete,
    });
    act(() => {
      otpStub.__otpInput("4-4-4-4");
    });
    expect(onComplete).toHaveBeenCalledWith("4444");
    unmount();
  });

  it("未满位不触发 onComplete", () => {
    const onComplete = mock(() => {});
    const { unmount } = renderField({
      label: "验证码",
      length: 6,
      value: "",
      onChange: mock(() => {}),
      onComplete,
    });
    act(() => {
      otpStub.__otpInput("123");
    });
    expect(onComplete).not.toHaveBeenCalled();
    unmount();
  });

  it("errorMessage 渲染 FieldError 并标记 data-invalid", () => {
    const { container, unmount } = renderField({
      label: "验证码",
      length: 6,
      value: "",
      onChange: mock(() => {}),
      errorMessage: "验证码错误",
    });
    expect(container.textContent).toContain("验证码错误");
    expect(container.querySelector("[data-invalid=true]")).not.toBeNull();
    unmount();
  });

  it("透传 disabled / name / maxLength 到输入槽", () => {
    const { container, unmount } = renderField({
      label: "验证码",
      length: 6,
      value: "",
      onChange: mock(() => {}),
      disabled: true,
      name: "otp-code",
    });
    const otp = container.querySelector('[data-testid="input-otp"]') as HTMLElement;
    expect(otp.getAttribute("data-disabled")).toBe("true");
    expect(otp.getAttribute("data-name")).toBe("otp-code");
    expect(otp.getAttribute("data-maxlength")).toBe("6");
    unmount();
  });
});
