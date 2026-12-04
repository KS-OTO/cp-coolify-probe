/// <reference lib="dom" />

/**
 * InputOTP 组件契约测试。
 *
 * 用户故事：作为用户，我在双因素验证/邮箱验证页面输入一次性验证码时，希望 OTP 输入框渲染出
 * 与 `maxLength` 一致的分格输入（InputOTPSlot）、支持分隔符（InputOTPSeparator）与 active 状态，
 * 且外部传入的 id / disabled / className / containerClassName 等 props 被正确透传与合并。
 *
 * 契约：
 * - InputOTP 渲染内部 input，透传 id / disabled 等 props，className 与内置样式合并
 * - containerClassName 应用到外层容器（含内置 flex 布局类）
 * - InputOTPGroup / InputOTPSlot / InputOTPSeparator 渲染对应 data-slot、children 与 className 合并
 * - 输入值后各 slot 展示对应字符
 */
import { describe, expect, it } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from "./input-otp";

function renderComponent(ui: React.ReactElement) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(ui);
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

describe("InputOTP", () => {
  it("渲染内部 input，透传 id / disabled，并带 data-slot='input-otp'", () => {
    const { container, unmount } = renderComponent(
      <InputOTP maxLength={4} id="otp-input" disabled>
        <InputOTPGroup>
          <InputOTPSlot index={0} />
          <InputOTPSlot index={1} />
        </InputOTPGroup>
      </InputOTP>,
    );
    const input = container.querySelector("[data-slot='input-otp']") as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(input.tagName).toBe("INPUT");
    expect(input.id).toBe("otp-input");
    expect(input.disabled).toBe(true);
    unmount();
  });

  it("className 合并到 input，containerClassName 合并到外层容器", () => {
    const { container, unmount } = renderComponent(
      <InputOTP maxLength={4} className="my-otp" containerClassName="my-container">
        <InputOTPGroup>
          <InputOTPSlot index={0} />
        </InputOTPGroup>
      </InputOTP>,
    );
    const input = container.querySelector("[data-slot='input-otp']")!;
    expect(input.className).toContain("my-otp");
    expect(input.className).toContain("disabled:cursor-not-allowed");
    const outer = container.querySelector("[class*='my-container']");
    expect(outer).not.toBeNull();
    expect(outer!.className).toContain("flex items-center gap-2");
    unmount();
  });

  it("InputOTPGroup 渲染 data-slot='input-otp-group' 并合并 className", () => {
    const { container, unmount } = renderComponent(
      <InputOTP maxLength={2}>
        <InputOTPGroup className="my-group">
          <InputOTPSlot index={0} />
        </InputOTPGroup>
      </InputOTP>,
    );
    const group = container.querySelector("[data-slot='input-otp-group']")!;
    expect(group.tagName).toBe("DIV");
    expect(group.className).toContain("my-group");
    expect(group.className).toContain("flex items-center");
    unmount();
  });

  it("InputOTPSlot 渲染 data-slot='input-otp-slot'，data-active 反映焦点态并合并 className", () => {
    const { container, unmount } = renderComponent(
      <InputOTP maxLength={3}>
        <InputOTPGroup>
          <InputOTPSlot index={0} className="my-slot" />
          <InputOTPSlot index={2} />
        </InputOTPGroup>
      </InputOTP>,
    );
    const slots = container.querySelectorAll("[data-slot='input-otp-slot']");
    expect(slots.length).toBe(2);
    expect(slots[0].getAttribute("data-active")).toBe("false");
    expect(slots[0].className).toContain("my-slot");
    unmount();
  });

  it("InputOTPSeparator 渲染 role='separator' 与图标", () => {
    const { container, unmount } = renderComponent(
      <InputOTP maxLength={4}>
        <InputOTPGroup>
          <InputOTPSlot index={0} />
          <InputOTPSeparator />
          <InputOTPSlot index={1} />
        </InputOTPGroup>
      </InputOTP>,
    );
    const sep = container.querySelector("[data-slot='input-otp-separator']")!;
    expect(sep.getAttribute("role")).toBe("separator");
    expect(sep.querySelector("svg")).not.toBeNull();
    unmount();
  });

  it("输入值后各 slot 展示对应字符", () => {
    const { container, unmount } = renderComponent(
      <InputOTP maxLength={4}>
        <InputOTPGroup>
          <InputOTPSlot index={0} />
          <InputOTPSlot index={1} />
          <InputOTPSlot index={2} />
          <InputOTPSlot index={3} />
        </InputOTPGroup>
      </InputOTP>,
    );
    const input = container.querySelector("input") as HTMLInputElement;
    // 与仓库既有约定一致：经原生 value setter 写入 + 派发 input 事件，触发 React onChange
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
    act(() => {
      setter?.call(input, "12");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const slots = container.querySelectorAll("[data-slot='input-otp-slot']");
    expect(slots[0].textContent).toBe("1");
    expect(slots[1].textContent).toBe("2");
    expect(slots[2].textContent).toBe("");
    expect(slots[3].textContent).toBe("");
    unmount();
  });
});
