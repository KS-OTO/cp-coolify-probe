/// <reference lib="dom" />
import { afterEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register({ url: "http://localhost/" });
} catch {
  /* 已注册（--isolate 独立运行时由此自注册 DOM） */
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import type { AnyFormApi } from "@tanstack/react-form";

import type { Root } from "react-dom/client";

// happy-dom 注册后再加载 react-dom/client（模块加载时即探测 DOM 能力）
const { createRoot } = await import("react-dom/client");

import {
  clearAuthFormServerError,
  focusFirstInvalidAuthFormControl,
  runAuthFormAction,
  setAuthFormServerError,
  submitAuthForm,
  useAuthForm,
} from "./auth-form";

/** 测试等待基元（withResolvers 线性控制流） */
function delay(ms: number): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, ms);
  return promise;
}

/** 轮询等待条件成立（异步提交流不依赖固定 sleep） */
async function waitFor(condition: () => boolean, timeoutMs = 1000): Promise<void> {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) throw new Error("waitFor 超时");
    await delay(10);
  }
}

/** 测试采集容器（属性写入，规避 render 期外部变量重赋值） */
const bag: {
  form?: AnyFormApi;
  submitted?: Record<string, unknown>;
  calls: number;
} = { calls: 0 };
const onInputSpy = mock(() => {});

function Harness({ defaultEmail = "", isPending = false }: { defaultEmail?: string; isPending?: boolean }) {
  const form = useAuthForm({
    defaultValues: { email: defaultEmail },
    onSubmit: async ({ value }) => {
      bag.calls += 1;
      await delay(20);
      bag.submitted = value as Record<string, unknown>;
    },
  });
  // 测试采集 seam：render 期捕获 form api 供断言直调（测试桩豁免 react/immutability）
  // oxlint-disable-next-line react/immutability
  bag.form = form as unknown as AnyFormApi;
  return (
    <form.AppForm>
      <form.AuthFormRoot data-testid="root" onInput={onInputSpy}>
        <form.AppField
          name="email"
          validators={{
            onSubmit: ({ value }) => (value.includes("@") ? undefined : "invalid email"),
          }}
        >
          {(field) => <field.AuthFormTextField label="Email" />}
        </form.AppField>
        <form.AuthFormServerError />
        <form.AuthFormSubmitButton isPending={isPending}>Send</form.AuthFormSubmitButton>
      </form.AuthFormRoot>
    </form.AppForm>
  );
}

let container: HTMLDivElement | undefined;
let root: Root | undefined;

function mount(props: { defaultEmail?: string; isPending?: boolean } = {}) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(<Harness {...props} />);
  });
}

function unmount() {
  act(() => root?.unmount());
  container?.remove();
  container = undefined;
  root = undefined;
  delete bag.form;
  delete bag.submitted;
  bag.calls = 0;
  onInputSpy.mockClear();
}

function emailInput(): HTMLInputElement {
  const input = document.body.querySelector<HTMLInputElement>('input[name="email"]');
  if (!input) throw new Error("email input 未渲染");
  return input;
}

function findButton(text: string): HTMLButtonElement {
  const button = Array.from(document.body.querySelectorAll("button")).find((b) => (b.textContent ?? "").includes(text));
  if (!button) throw new Error(`按钮未渲染：${text}`);
  return button;
}

/** 受控输入变更（React 19 监听原生 input 事件） */
function setInput(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(el, value);
  act(() => {
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function settle(times = 3) {
  for (let i = 0; i < times; i += 1) await act(async () => {});
}

async function clickSubmit() {
  act(() => {
    findButton("Send").click();
  });
  await settle();
}

afterEach(unmount);

describe("auth-form（registry 表单基建）", () => {
  it("渲染受控字段与提交按钮", () => {
    mount();
    const input = emailInput();
    expect(input.value).toBe("");
    expect(input.getAttribute("aria-invalid")).toBe("false");
    const button = findButton("Send");
    expect(button.disabled).toBe(false);
    expect(button.getAttribute("aria-busy")).toBeNull();
  });

  it("无效提交：字段错误渲染 + 焦点落到首个非法控件", async () => {
    mount();
    const input = emailInput();
    act(() => {
      input.dispatchEvent(new Event("blur"));
    });
    await clickSubmit();
    expect(bag.calls).toBe(0);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(document.body.textContent).toContain("invalid email");
    await delay(30);
    expect(document.activeElement).toBe(input);
  });

  it("有效提交：onSubmit 收到表单值且错误态清除", async () => {
    mount();
    setInput(emailInput(), "user@dev.test");
    expect(onInputSpy).toHaveBeenCalled();
    act(() => {
      findButton("Send").click();
    });
    await waitFor(() => bag.submitted !== undefined);
    expect(bag.submitted).toEqual({ email: "user@dev.test" });
    expect(emailInput().getAttribute("aria-invalid")).toBe("false");
    expect(document.body.textContent).not.toContain("invalid email");
  });

  it("提交进行中不重复触发（双击守卫）且 isPending 禁用按钮", async () => {
    mount();
    setInput(emailInput(), "user@dev.test");
    act(() => {
      findButton("Send").click();
      findButton("Send").click();
    });
    await waitFor(() => bag.calls > 0);
    await delay(40);
    expect(bag.calls).toBe(1);

    act(() => {
      root?.render(<Harness defaultEmail="user@dev.test" isPending />);
    });
    await settle(1);
    const button = findButton("Send");
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(button.querySelector("svg")).not.toBeNull();
  });

  it("submitAuthForm 返回校验结果", async () => {
    mount();
    const form = bag.form;
    expect(form).toBeDefined();

    setInput(emailInput(), "user@dev.test");
    await expect(submitAuthForm(form!)).resolves.toBe(true);

    setInput(emailInput(), "broken");
    await expect(submitAuthForm(form!)).resolves.toBe(false);
  });

  it("submitAuthForm：handleSubmit 抛错 → catch 兜底写入 onServer（117-121 分支）", async () => {
    mount();
    const form = bag.form!;
    const throwing = Object.create(form) as AnyFormApi;
    Object.defineProperty(throwing, "handleSubmit", {
      value: async () => {
        throw new Error("transport exploded");
      },
    });
    await expect(submitAuthForm(throwing, "发送失败")).resolves.toBe(false);
    // 已有 onServer 错误时不覆盖（幂等守卫）
    const twice = await submitAuthForm(throwing, "发送失败");
    expect(twice).toBe(false);
  });

  it("runAuthFormAction：成功放行 / 失败写入 onServer 错误", async () => {
    mount();
    const form = bag.form!;
    await expect(runAuthFormAction(form, async () => "ok")).resolves.toBe(true);

    await expect(
      runAuthFormAction(
        form,
        async () => {
          throw new Error("api down");
        },
        "fallback",
      ),
    ).resolves.toBe(false);
    expect(form.state.errorMap.onServer).toBeTruthy();

    clearAuthFormServerError(form);
    expect(form.state.errorMap.onServer).toBeUndefined();
  });

  it("setAuthFormServerError 渲染服务端错误并可清除", async () => {
    mount();
    const form = bag.form!;
    setAuthFormServerError(form, new Error("boom"), "fallback");
    await settle(1);
    expect(document.body.textContent).toContain("boom");

    clearAuthFormServerError(form);
    await settle(1);
    expect(document.body.textContent).not.toContain("boom");
  });

  it("字段级 server 错误经输入变更清除（clearAuthFormFieldServerError）", async () => {
    mount();
    const form = bag.form!;
    form.setFieldMeta("email" as never, { errorMap: { onServer: { message: "stale" } } } as never);
    expect(
      (form.getFieldMeta("email" as never) as { errorMap?: Record<string, unknown> } | undefined)?.errorMap?.onServer,
    ).toBeTruthy();

    setInput(emailInput(), "user@dev.test");
    expect(
      (form.getFieldMeta("email" as never) as { errorMap?: Record<string, unknown> } | undefined)?.errorMap?.onServer,
    ).toBeUndefined();
  });

  it("表单级 input 事件（非输入控件目标）不清字段且不抛错", async () => {
    mount();
    act(() => {
      document.body.querySelector('[data-testid="root"]')?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(onInputSpy).toHaveBeenCalled();
  });

  it("focusFirstInvalidAuthFormControl 聚焦首个非法控件", async () => {
    const formEl = document.createElement("form");
    const input = document.createElement("input");
    input.setAttribute("aria-invalid", "true");
    formEl.appendChild(input);
    document.body.appendChild(formEl);
    try {
      focusFirstInvalidAuthFormControl(formEl);
      await delay(30);
      expect(document.activeElement).toBe(input);
    } finally {
      formEl.remove();
    }
  });

  it("原生 invalid 事件冒泡 → onInvalid 接线执行不抛错（聚焦行为由提交用例覆盖）", async () => {
    mount();
    const input = emailInput();
    // 先制造非法态（提交失败 → aria-invalid=true），invalid 事件才有可聚焦目标
    act(() => {
      input.dispatchEvent(new Event("blur"));
    });
    await clickSubmit();
    expect(input.getAttribute("aria-invalid")).toBe("true");
    await act(async () => {
      input.dispatchEvent(new Event("invalid", { bubbles: true, cancelable: true }));
    });
    await delay(30);
    expect(input.getAttribute("aria-invalid")).toBe("true");
  });
});
