/// <reference lib="dom" />

/**
 * 用户故事：作为注册/资料页用户，我需要用户名输入框带长度约束与可用性即时反馈，
 * 空值提交时不会被当成非法值。
 *
 * 覆盖：标签/占位/长度属性渲染、输入透传（空串归一为 null）、前缀展示、
 * 可用/被占用/查询中三种可用性指示、插件文案与官方英文回退、禁用态。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

import * as realAuthUi from "@better-auth-ui/react";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register({ url: "http://localhost/" });
} catch {
  /* 已注册（--isolate 独立运行时由此自注册 DOM） */
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// 动态导入是本文件的必需形态（非风格选择）：
// 1. react-dom/client 必须在 happy-dom 全局注册之后加载；
// 2. 被测组件必须在 mock.module 生效之后加载，否则拿到真实通道。
const { createRoot } = await import("react-dom/client");

import React, { act } from "react";

import { USERNAME_MAX_LENGTH, USERNAME_MIN_LENGTH } from "@/lib/auth/username-policy";

const mockUseAuth = mock(() => ({}));
const mockReset = mock(() => {});
const mockMaybeExecute = mock(() => {});
const mockUseIsUsernameAvailable = mock(() => ({
  mutate: mock(() => {}),
  data: undefined as { available: boolean } | undefined,
  error: undefined as unknown,
  reset: mockReset,
}));

mock.module("@better-auth-ui/react", () => ({
  ...realAuthUi,
  useAuth: mockUseAuth,
}));

mock.module("@better-auth-ui/react/plugins/username", () => ({
  useIsUsernameAvailable: mockUseIsUsernameAvailable,
}));

mock.module("@tanstack/react-pacer", () => ({
  useDebouncer: () => ({ maybeExecute: mockMaybeExecute }),
}));

// 被测组件需在 mock.module 之后导入（见上方动态导入说明）。
const { UsernameField } = await import("./username-field");

type FieldProps = React.ComponentProps<typeof UsernameField>;

const baseField = {
  name: "username",
  type: "string",
  label: "用户名",
  placeholder: "输入用户名",
  required: false,
} as FieldProps["field"];

function defaultAuth(plugins: unknown[] = []) {
  return {
    authClient: { id: "client" },
    localization: {
      auth: {
        fieldRequired: "必填",
        tooLong: "最多 {{max}} 个字符",
        tooShort: "至少 {{min}} 个字符",
      },
    },
    plugins,
  };
}

function renderField(overrides: Partial<FieldProps> = {}) {
  const onChange = mock((_value: unknown) => {});
  const onBlur = mock(() => {});
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);

  act(() => {
    root.render(
      React.createElement(UsernameField, {
        field: baseField,
        name: "additionalFields.username",
        onBlur,
        onChange,
        value: "",
        ...overrides,
      } as FieldProps),
    );
  });

  return {
    container,
    onChange,
    onBlur,
    unmount: () => {
      act(() => {
        root.unmount();
      });
      document.body.removeChild(container);
    },
  };
}

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  act(() => {
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => {
  mockUseIsUsernameAvailable.mockReset();
  mockMaybeExecute.mockReset();
  mockReset.mockReset();
  mockUseIsUsernameAvailable.mockReturnValue({
    mutate: mock(() => {}),
    data: undefined,
    error: undefined,
    reset: mockReset,
  });
  mockUseAuth.mockReturnValue(defaultAuth());
});

describe("UsernameField", () => {
  it("渲染标签、占位符与规范化长度约束", () => {
    const { container, unmount } = renderField();
    const input = container.querySelector("input") as HTMLInputElement;

    expect(container.textContent).toContain("用户名");
    expect(input.getAttribute("placeholder")).toBe("输入用户名");
    expect(input.getAttribute("minLength")).toBe(String(USERNAME_MIN_LENGTH));
    expect(input.getAttribute("maxLength")).toBe(String(USERNAME_MAX_LENGTH));
    expect(input.getAttribute("autocomplete")).toBe("username");
    expect(input.required).toBe(false);
    unmount();
  });

  it("输入透传字符串，清空归一为 null", () => {
    const typed = renderField();
    setInputValue(typed.container.querySelector("input") as HTMLInputElement, "alice");
    expect(typed.onChange).toHaveBeenLastCalledWith("alice");
    expect(mockMaybeExecute).toHaveBeenLastCalledWith("alice");
    typed.unmount();

    // 受控输入：清空场景需要非空初始值，否则 React 值追踪会吞掉同值事件
    const cleared = renderField({ value: "alice" });
    setInputValue(cleared.container.querySelector("input") as HTMLInputElement, "");
    expect(cleared.onChange).toHaveBeenLastCalledWith(null);
    expect(mockReset).toHaveBeenCalled();
    cleared.unmount();
  });

  it("field.required 与 isPending 透传到输入框", () => {
    const { container, unmount } = renderField({
      field: { ...baseField, required: true },
      isPending: true,
    });
    const input = container.querySelector("input") as HTMLInputElement;

    expect(input.required).toBe(true);
    expect(input.disabled).toBe(true);
    unmount();
  });

  it("可用性查询中显示 spinner，可用/占用显示不同指示与官方英文 aria-label", () => {
    const pending = renderField({ value: "alice" });
    expect(pending.container.querySelector("[role=status]")).not.toBeNull();
    pending.unmount();

    mockUseIsUsernameAvailable.mockReturnValue({
      mutate: mock(() => {}),
      data: { available: true },
      error: undefined,
      reset: mockReset,
    });
    const available = renderField({ value: "alice" });
    expect(available.container.querySelector('[aria-label="Username is available"]')).not.toBeNull();
    available.unmount();

    mockUseIsUsernameAvailable.mockReturnValue({
      mutate: mock(() => {}),
      data: { available: false },
      error: undefined,
      reset: mockReset,
    });
    const taken = renderField({ value: "alice" });
    expect(
      taken.container.querySelector('[aria-label="Username is already taken. Please try another."]'),
    ).not.toBeNull();
    taken.unmount();
  });

  it("插件实例提供前缀与本地化文案时优先使用", () => {
    mockUseAuth.mockReturnValue(
      defaultAuth([
        {
          id: "username",
          usernamePrefix: "@",
          localization: {
            username: "用户名",
            usernameAvailable: "用户名可用",
            usernameTaken: "用户名已被占用",
          },
        },
      ]),
    );
    mockUseIsUsernameAvailable.mockReturnValue({
      mutate: mock(() => {}),
      data: { available: true },
      error: undefined,
      reset: mockReset,
    });

    const { container, unmount } = renderField({ value: "alice" });
    expect(container.textContent).toContain("@");
    expect(container.querySelector('[aria-label="用户名可用"]')).not.toBeNull();
    unmount();
  });

  it("值与当前用户名相同则不触发查重指示", () => {
    const { container, unmount } = renderField({
      value: "alice",
      field: { ...baseField, defaultValue: "alice" },
    });
    expect(container.querySelector("[role=status]")).toBeNull();
    unmount();
  });
});
