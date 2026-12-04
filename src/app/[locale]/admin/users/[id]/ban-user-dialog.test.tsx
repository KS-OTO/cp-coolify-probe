/// <reference lib="dom" />

/**
 * BanUserDialog 测试。
 *
 * - 默认原因与服务端 `defaultBanReason` 同源
 * - 自定义原因 + 时长（天 → 秒）提交
 * - 空原因回退默认值；永久封禁不传 `banExpiresIn`
 * - busy 态禁用提交按钮
 */
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register({ url: "http://localhost/" });
} catch {
  /* 已注册 */
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { createRoot } = await import("react-dom/client");

import React, { act } from "react";

mock.module("next-intlayer", () => ({
  useIntlayer: () => ({
    banAction: "禁用账号",
    banConfirmDesc: "将禁用该账号",
    banReasonLabel: "封禁原因",
    banReasonPlaceholder: "填写原因",
    banDurationLabel: "封禁时长",
    banDurationPermanent: "永久封禁",
    banDurationDays: "{days} 天",
    cancel: "取消",
    confirm: "确认",
  }),
}));

// Radix Select 在 happy-dom 的事件模拟不稳定 → 用原生 select 映射同一契约
mock.module("@/components/ui/select", () => ({
  Select: ({
    value,
    onValueChange,
    children,
  }: {
    value: string;
    onValueChange: (value: string) => void;
    children: React.ReactNode;
  }) =>
    React.createElement(
      "select",
      { value, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => onValueChange(e.target.value) },
      children,
    ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: React.ReactNode }) => React.createElement(React.Fragment, null, children),
  SelectItem: ({ value, children }: { value: string; children: React.ReactNode }) =>
    React.createElement("option", { value }, children),
}));

const { BanUserDialog } = await import("./ban-user-dialog");
const { ADMIN_DEFAULT_BAN_REASON } = await import("@/lib/auth/admin-constants");

let container: HTMLDivElement | undefined;
let root: ReturnType<typeof createRoot> | undefined;

function render(props: {
  busy?: boolean;
  onOpenChange?: (open: boolean) => void;
  onSubmit?: (input: unknown) => void;
}) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(
      React.createElement(BanUserDialog, {
        open: true,
        busy: props.busy ?? false,
        onOpenChange: props.onOpenChange ?? (() => {}),
        onSubmit: props.onSubmit ?? (() => {}),
      }),
    );
  });
}

function inputByLabel(text: string): HTMLInputElement {
  const input = Array.from(document.body.querySelectorAll("input")).find((el) => el.id.includes("ban-reason"));
  if (!input) throw new Error(`input for ${text} missing`);
  return input;
}

beforeEach(() => {
  document.body.innerHTML = "";
});
afterEach(() => {
  if (root) act(() => root!.unmount());
  root = undefined;
  container = undefined;
});

describe("BanUserDialog", () => {
  it("打开时默认原因为 ADMIN_DEFAULT_BAN_REASON", () => {
    render({});
    expect(inputByLabel("封禁原因").value).toBe(ADMIN_DEFAULT_BAN_REASON);
  });

  it("自定义原因 + 7 天 → 提交 banReason 与 banExpiresIn=604800", () => {
    const onSubmit = mock((..._args: unknown[]) => {});
    render({ onSubmit });
    const input = inputByLabel("封禁原因");
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    act(() => {
      setter?.call(input, "恶意刷单");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const select = document.body.querySelector("select");
    expect(select).toBeDefined();
    act(() => {
      (select as HTMLSelectElement).value = "7";
      select!.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const confirm = Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent === "确认");
    act(() => confirm!.click());
    expect(onSubmit).toHaveBeenCalledWith({ banReason: "恶意刷单", banExpiresIn: 604800 });
  });

  it("空原因回退默认值；永久封禁不携带 banExpiresIn", () => {
    const onSubmit = mock((..._args: unknown[]) => {});
    render({ onSubmit });
    const input = inputByLabel("封禁原因");
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    act(() => {
      setter?.call(input, "   ");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const confirm = Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent === "确认");
    act(() => confirm!.click());
    expect(onSubmit).toHaveBeenCalledWith({ banReason: ADMIN_DEFAULT_BAN_REASON });
  });

  it("busy 态提交按钮禁用", () => {
    render({ busy: true });
    const confirm = Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent?.includes("确认"));
    expect(confirm?.disabled).toBe(true);
  });
});
