/// <reference lib="dom" />

/**
 * Form（react-hook-form FormProvider 封装）：用真实 useForm + Controller，
 * 渲染 FormField/FormItem/FormLabel/FormControl/FormMessage；
 * 通过 form.trigger 触发必填校验，断言 FormMessage 渲染错误消息。
 */
import { describe, it, expect } from "bun:test";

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

import React, { act, useEffect } from "react";

import { createRoot } from "react-dom/client";
import { useForm, type UseFormReturn } from "react-hook-form";

import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "./form";

let capturedForm: UseFormReturn<{ email: string }> | null = null;

function FormDemo() {
  const form = useForm<{ email: string }>({ defaultValues: { email: "" } });
  // 合规捕获：effect 中写外部变量
  useEffect(() => {
    capturedForm = form;
  });
  return (
    <Form {...form}>
      <FormField
        name="email"
        rules={{ required: "邮箱必填" }}
        render={({ field }) => (
          <FormItem>
            <FormLabel>邮箱</FormLabel>
            <FormControl>
              <input {...field} />
            </FormControl>
            <FormDescription>请输入邮箱</FormDescription>
            <FormMessage />
          </FormItem>
        )}
      />
    </Form>
  );
}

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

describe("Form（表单组件）", () => {
  it("渲染 FormItem/FormLabel/FormControl/FormDescription，无错误时不渲染 FormMessage", () => {
    const { container, unmount } = renderComponent(<FormDemo />);
    expect(container.querySelector("[data-slot='form-item']")).not.toBeNull();
    expect(container.querySelector("[data-slot='form-label']")?.textContent).toContain("邮箱");
    expect(container.querySelector("[data-slot='form-control']")?.tagName).toBe("INPUT");
    expect(container.querySelector("[data-slot='form-description']")?.textContent).toContain("请输入邮箱");
    expect(container.querySelector("[data-slot='form-message']")).toBeNull();
    expect(container.querySelector("[data-slot='form-label']")?.getAttribute("data-error")).toBe("false");
    unmount();
  });

  it("触发必填校验后 FormMessage 渲染错误消息", async () => {
    const { container, unmount } = renderComponent(<FormDemo />);
    await act(async () => {
      await capturedForm?.trigger("email");
    });
    const message = container.querySelector("[data-slot='form-message']");
    expect(message?.textContent).toContain("邮箱必填");
    expect(container.querySelector("[data-slot='form-label']")?.getAttribute("data-error")).toBe("true");
    expect(container.querySelector("[data-slot='form-control']")?.getAttribute("aria-invalid")).toBe("true");
    unmount();
  });

  it("合法值校验通过后不再显示错误", async () => {
    const { container, unmount } = renderComponent(<FormDemo />);
    await act(async () => {
      capturedForm?.setValue("email", "a@b.com", { shouldValidate: true });
      await capturedForm?.trigger("email");
    });
    expect(container.querySelector("[data-slot='form-message']")).toBeNull();
    unmount();
  });
});
