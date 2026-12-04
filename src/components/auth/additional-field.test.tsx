/// <reference lib="dom" />

/**
 * AdditionalField 测试。
 *
 * - field.render 自定义渲染器
 * - hidden/textarea/number/switch/checkbox/select/combobox/date/datetime/input 各分支
 * - prefix/suffix/copyable 的 InputGroup 变体；复制按钮写剪贴板
 * - optionalLabel 追加到非必填字段标签
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

import * as realAuthUi from "@better-auth-ui/react";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register({ url: "http://localhost/" });
} catch {
  /* 已注册（--isolate 独立运行时由此自注册 DOM） */
}

// Radix Slider 依赖 ResizeObserver / matchMedia（无窗环境由 GlobalRegistrator 补齐，双保险）
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as never;
globalThis.matchMedia ??= ((q: string) =>
  ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
    media: q,
    onchange: null,
  }) as MediaQueryList) as never;

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// react-dom/client 必须在 happy-dom 全局注册后加载（模块加载时检测
// "oninput" in document，先于注册加载会让 onChange 输入事件失效）
const { createRoot } = await import("react-dom/client");

import React, { act } from "react";

const mockWriteText = mock(async () => {});
const mockToastError = mock(() => {});
const mockUseAuth = mock(() => ({}));

// 覆盖单个 hook 时展开真实模块，避免工厂遗漏的命名导出在 ESM 下抛 SyntaxError
mock.module("@better-auth-ui/react", () => ({
  ...realAuthUi,
  useAuth: mockUseAuth,
}));

mock.module("sonner", () => ({
  toast: { error: mockToastError, success: mock(() => {}) },
}));

mock.module("next-intl", () => ({
  useLocale: () => "en",
}));

const { AdditionalField } = await import("./additional-field");

type FieldConfig = Record<string, unknown>;

type RenderProps = {
  name: string;
  field: FieldConfig;
  /** Controlled value; defaults to the field config's `defaultValue`. */
  value?: unknown;
  isPending?: boolean;
  optionalLabel?: string;
  isInvalid?: boolean;
  errors?: unknown[];
  onChange?: (value: unknown) => void;
};

function renderField(props: RenderProps) {
  const { value, onChange, ...rest } = props;
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      React.createElement(AdditionalField, {
        ...rest,
        value: value === undefined ? (rest.field.defaultValue ?? null) : value,
        onBlur: () => {},
        onChange: onChange ?? (() => {}),
      } as never),
    );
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

beforeEach(() => {
  mockWriteText.mockReset();
  mockToastError.mockReset();
  mockUseAuth.mockReset();
  mockUseAuth.mockReturnValue({
    localization: {
      settings: { copyToClipboard: "复制", copiedToClipboard: "已复制", time: "时间" },
      errors: { copyFailed: "复制失败" },
    },
  });
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: mockWriteText },
  });
});

describe("AdditionalField", () => {
  it("field.render 渲染自定义字段并透传 props", () => {
    const renderer = mock((props: Record<string, unknown>) =>
      React.createElement("div", { "data-testid": "custom-field" }, String(props.name)),
    );
    const { container, unmount } = renderField({
      name: "custom",
      field: { type: "text", label: "自定义", render: renderer },
      isPending: true,
      optionalLabel: "（选填）",
    });
    expect(container.querySelector('[data-testid="custom-field"]')?.textContent).toBe("custom");
    expect(renderer).toHaveBeenCalled();
    const args = renderer.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(args.name).toBe("custom");
    expect(args.isPending).toBe(true);
    unmount();
  });

  it("hidden 类型渲染隐藏 input 并序列化受控值", () => {
    const { container, unmount } = renderField({
      name: "token",
      field: { type: "text", inputType: "hidden", defaultValue: "secret" },
    });
    const input = container.querySelector('input[name="token"]') as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(input.type).toBe("hidden");
    expect(input.value).toBe("secret");
    unmount();
  });

  it("textarea 分支渲染文本域", () => {
    const { container, unmount } = renderField({
      name: "bio",
      field: { type: "text", inputType: "textarea", label: "简介", defaultValue: "hi" },
    });
    const textarea = container.querySelector('[data-slot="textarea"]') as HTMLTextAreaElement;
    expect(textarea).not.toBeNull();
    expect(textarea.name).toBe("bio");
    expect(textarea.value).toBe("hi");
    expect(container.textContent).toContain("简介");
    unmount();
  });

  it("number 分支按 formatOptions 计算 step/inputMode", () => {
    const { container, unmount } = renderField({
      name: "age",
      field: {
        type: "number",
        label: "年龄",
        formatOptions: { maximumFractionDigits: 2 },
        min: 0,
        max: 10,
      },
    });
    const input = container.querySelector('input[name="age"]') as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(input.type).toBe("number");
    expect(input.inputMode).toBe("decimal");
    expect(input.step).toBe("0.01");
    unmount();
  });

  it("boolean → switch 分支，defaultValue=true 勾选", () => {
    const { container, unmount } = renderField({
      name: "subscribe",
      field: { type: "boolean", label: "订阅", defaultValue: true },
    });
    const switchEl = container.querySelector('[data-slot="switch"]');
    expect(switchEl).not.toBeNull();
    expect(switchEl?.getAttribute("data-state")).toBe("checked");
    unmount();
  });

  it("checkbox 分支渲染并勾选", () => {
    const { container, unmount } = renderField({
      name: "agree",
      field: { type: "text", inputType: "checkbox", label: "同意" },
      value: true,
    });
    const checkbox = container.querySelector('[data-slot="checkbox"]');
    expect(checkbox).not.toBeNull();
    expect(checkbox?.getAttribute("data-state")).toBe("checked");
    unmount();
  });

  it("select 分支渲染 trigger", () => {
    const { container, unmount } = renderField({
      name: "city",
      field: {
        type: "text",
        inputType: "select",
        label: "城市",
        options: [
          { value: "bj", label: "北京" },
          { value: "sh", label: "上海" },
        ],
        defaultValue: "bj",
      },
    });
    expect(container.querySelector('[data-slot="select-trigger"]')).not.toBeNull();
    expect(container.textContent).toContain("城市");
    unmount();
  });

  it("combobox 分支渲染输入组", () => {
    const { container, unmount } = renderField({
      name: "tag",
      field: {
        type: "text",
        inputType: "combobox",
        label: "标签",
        options: [{ value: "a", label: "A" }],
      },
    });
    expect(container.querySelector('[data-slot="input-group"]')).not.toBeNull();
    unmount();
  });

  it("date 分支渲染日历触发按钮并展示已选日期", () => {
    const { container, unmount } = renderField({
      name: "birthday",
      field: { type: "date", label: "生日", defaultValue: "2024-01-15" },
    });
    const trigger = container.querySelector('[data-slot="popover-trigger"]') as HTMLElement;
    expect(trigger).not.toBeNull();
    expect(trigger.getAttribute("data-empty")).toBe("false");
    expect(trigger.textContent).toContain("2024");
    expect(container.querySelector('input[type="time"]')).toBeNull();
    unmount();
  });

  it("datetime 分支额外渲染时间输入", () => {
    const { container, unmount } = renderField({
      name: "meeting",
      field: {
        type: "text",
        inputType: "datetime",
        label: "会议",
        defaultValue: new Date(2024, 0, 15, 10, 30, 0),
      },
    });
    const timeInput = container.querySelector('input[type="time"]') as HTMLInputElement;
    expect(timeInput).not.toBeNull();
    expect(timeInput.value).toContain("10:30");
    unmount();
  });

  it("默认 input 分支：prefix/suffix 渲染 addon", () => {
    const { container, unmount } = renderField({
      name: "username",
      field: { type: "text", label: "用户名", prefix: "@", suffix: "USD" },
    });
    const addons = container.querySelectorAll('[data-slot="input-group-addon"]');
    expect(addons.length).toBe(2);
    expect(container.textContent).toContain("@");
    expect(container.textContent).toContain("USD");
    unmount();
  });

  it("copyable 复制按钮 → 写入剪贴板并显示勾选", () => {
    const { container, unmount } = renderField({
      name: "apiKey",
      field: { type: "text", label: "密钥", copyable: true, defaultValue: "abc" },
    });
    const input = container.querySelector('input[name="apiKey"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, "xyz");
    const copyButton = container.querySelector('button[aria-label="复制"]') as HTMLButtonElement;
    act(() => {
      copyButton.click();
    });
    expect(mockWriteText).toHaveBeenCalledWith("xyz");
    unmount();
  });

  it("复制失败 → toast.error", async () => {
    mockWriteText.mockRejectedValueOnce(new Error("denied"));
    const { container, unmount } = renderField({
      name: "apiKey",
      field: { type: "text", label: "密钥", copyable: true, defaultValue: "abc" },
    });
    const copyButton = container.querySelector('button[aria-label="复制"]') as HTMLButtonElement;
    act(() => {
      copyButton.click();
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockToastError).toHaveBeenCalledWith("复制失败");
    unmount();
  });

  it("optionalLabel 追加到非必填字段标签", () => {
    const { container, unmount } = renderField({
      name: "nickname",
      field: { type: "text", label: "昵称", required: false },
      optionalLabel: "（选填）",
    });
    expect(container.querySelector('[data-slot="field-label"]')?.textContent).toContain("（选填）");
    unmount();
  });

  it("number 分支：数值 defaultValue 直接作为输入默认值", () => {
    const { container, unmount } = renderField({
      name: "age",
      field: { type: "number", inputType: "number", label: "年龄", defaultValue: 42 },
    });
    const input = container.querySelector('input[name="age"]') as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(input.value).toBe("42");
    unmount();
  });

  it("date 分支：value 为 null → 触发器空态占位", () => {
    const { container, unmount } = renderField({
      name: "anniversary",
      field: { type: "date", label: "纪念日", defaultValue: null },
    });
    const trigger = container.querySelector('[data-slot="popover-trigger"]') as HTMLElement;
    expect(trigger).not.toBeNull();
    expect(trigger.getAttribute("data-empty")).toBe("true");
    unmount();
  });

  it("date 分支：isInvalid 标记 Field 与触发器 aria-invalid", () => {
    const { container, unmount } = renderField({
      name: "birthday",
      field: { type: "date", label: "生日", required: true },
      isInvalid: true,
      errors: [{ message: "请选择日期" }],
    });
    const field = container.querySelector('[data-slot="field"]') as HTMLElement;
    expect(field.getAttribute("data-invalid")).toBe("true");
    const trigger = container.querySelector('[data-slot="popover-trigger"]') as HTMLElement;
    expect(trigger.getAttribute("aria-invalid")).toBe("true");
    expect(container.textContent).toContain("请选择日期");
    unmount();
  });

  it("date 分支：选择日期 → onChange 收到当日零点的 Date 并关闭弹层", async () => {
    const onChange = mock(() => {});
    const { container, unmount } = renderField({
      name: "birthday",
      field: { type: "date", label: "生日" },
      onChange,
    });
    const trigger = container.querySelector('[data-slot="popover-trigger"]') as HTMLElement;
    act(() => {
      trigger.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
    for (let i = 0; i < 20 && !document.body.querySelector('[data-slot="popover-content"]'); i++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const dayButton = document.body.querySelector(
      '[data-slot="popover-content"] [data-day] button',
    ) as HTMLButtonElement;
    expect(dayButton).not.toBeNull();
    act(() => {
      dayButton.click();
    });
    expect(onChange).toHaveBeenCalledTimes(1);
    const picked = onChange.mock.calls[0]?.[0] as Date;
    expect(picked).toBeInstanceOf(Date);
    expect(picked.getHours()).toBe(0);
    expect(picked.getMinutes()).toBe(0);
    // 非 datetime：选择后关闭弹层
    expect(document.body.querySelector('[data-slot="popover-content"]')).toBeNull();
    unmount();
  });

  it("slider 分支渲染滑块与数值显示，键盘步进触发 onChange", () => {
    const onChange = mock(() => {});
    const { container, unmount } = renderField({
      name: "level",
      field: {
        type: "number",
        inputType: "slider",
        label: "等级",
        min: 0,
        max: 100,
        defaultValue: 20,
      },
      onChange,
    });
    const thumb = container.querySelector("[data-slot='slider-thumb']") as HTMLElement;
    expect(thumb).not.toBeNull();
    const display = container.querySelector("span.tabular-nums");
    expect(display?.textContent).toContain("20");
    act(() => {
      thumb.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    });
    expect(onChange).toHaveBeenCalledWith(21);
    unmount();
  });

  it("slider 分支：非数值 value 回退到 min", () => {
    const { container, unmount } = renderField({
      name: "level",
      field: {
        type: "number",
        inputType: "slider",
        label: "等级",
        min: 5,
        max: 100,
        defaultValue: 35,
      },
      value: "35",
    });
    const display = container.querySelector("span.tabular-nums");
    expect(display?.textContent).toContain("5");
    unmount();
  });

  it("combobox 分支：展开后经 render prop 渲染选项", async () => {
    const { container, unmount } = renderField({
      name: "tag",
      field: {
        type: "text",
        inputType: "combobox",
        label: "标签",
        options: [
          { value: "a", label: "Alpha" },
          { value: "b", label: "Beta" },
        ],
      },
    });
    const triggerButton = container.querySelector("[data-slot='input-group-button']") as HTMLElement;
    act(() => {
      triggerButton.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
    for (let i = 0; i < 20 && !document.body.querySelector("[data-slot='combobox-item']"); i++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const items = [...document.body.querySelectorAll("[data-slot='combobox-item']")].map((node) => node.textContent);
    expect(items).toContain("Alpha");
    expect(items).toContain("Beta");
    unmount();
  });

  it("复制成功 1.5s 后勾选图标自动复原（setTimeout 重置）", async () => {
    const { container, unmount } = renderField({
      name: "apiKey",
      field: { type: "text", label: "密钥", copyable: true, defaultValue: "abc" },
    });
    const copyButton = container.querySelector('button[aria-label="复制"]') as HTMLButtonElement;
    act(() => {
      copyButton.click();
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(copyButton.querySelector("svg")?.getAttribute("class")).toContain("lucide-check");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2200));
    });
    expect(copyButton.querySelector("svg")?.getAttribute("class")).toContain("lucide-copy");
    unmount();
  });

  it("date 分支：触发器展示 placeholder 空态文案", () => {
    const { container, unmount } = renderField({
      name: "birthday",
      field: { type: "date", label: "生日", placeholder: "选择日期" },
    });
    const trigger = container.querySelector('[data-slot="popover-trigger"]') as HTMLElement;
    expect(trigger.textContent).toContain("选择日期");
    unmount();
  });

  it("datetime 分支：修改时间输入 → onChange 按本地时间合并 Date", () => {
    const onChange = mock(() => {});
    const { container, unmount } = renderField({
      name: "meeting",
      field: {
        type: "text",
        inputType: "datetime",
        label: "会议",
        defaultValue: new Date(2024, 0, 15, 10, 30, 0),
      },
      onChange,
    });
    const timeInput = container.querySelector('input[type="time"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
    setter?.call(timeInput, "08:15:00");
    act(() => {
      timeInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledTimes(1);
    const merged = onChange.mock.calls[0]?.[0] as Date;
    expect(merged).toBeInstanceOf(Date);
    expect(merged.getHours()).toBe(8);
    expect(merged.getMinutes()).toBe(15);
    unmount();
  });
});
