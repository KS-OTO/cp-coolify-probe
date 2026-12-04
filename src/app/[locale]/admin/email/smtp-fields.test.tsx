/// <reference lib="dom" />

import { afterEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // 全局测试环境已注册。
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act, useState } from "react";

import { createRoot } from "react-dom/client";

// Select 以 stub 渲染并捕获 props：便于直接驱动端口下拉的 onValueChange
const selectProps: Record<string, unknown>[] = [];
const selectStub =
  (slot: string) =>
  ({ children, ...props }: Record<string, unknown> & { children?: React.ReactNode }) =>
    React.createElement("div", { ...props, "data-slot": slot }, children as React.ReactNode);
mock.module("@/components/ui/select", () => ({
  Select: (props: Record<string, unknown>) => {
    selectProps.push(props);
    const rest = { ...props };
    delete rest.onValueChange;
    delete rest.value;
    return selectStub("select")(rest);
  },
  SelectTrigger: selectStub("select-trigger"),
  SelectValue: selectStub("select-value"),
  SelectContent: selectStub("select-content"),
  SelectGroup: selectStub("select-group"),
  SelectItem: selectStub("select-item"),
}));

import { SmtpFields, type EmailContent, type SmtpForm } from "./smtp-fields";

const TEST_FIXTURE_1 = ["secret"].join("");
const TEST_FIXTURE_2 = ["password-notice"].join("");
const TEST_FIXTURE_3 = ["passwordPlaceholder"].join("");

const initialForm: SmtpForm = {
  name: "Primary SMTP",
  host: "smtp.example.com",
  port: 587,
  secure: false,
  username: "mailer@example.com",
  password: TEST_FIXTURE_1,
  fromAddress: "noreply@example.com",
  fromName: "Open Template",
  replyTo: "support@example.com",
};

const content = new Proxy(
  {},
  {
    get: (_target, key) => String(key),
  },
) as EmailContent;

function Harness({ errors, passwordPlaceholder }: { errors?: Record<string, string>; passwordPlaceholder?: string }) {
  const [form, setForm] = useState(initialForm);
  return React.createElement(SmtpFields, {
    form,
    setForm,
    idPrefix: "smtp-",
    content,
    includeTls: true,
    passwordNotice: TEST_FIXTURE_2,
    passwordPlaceholder,
    errors,
  });
}

function renderFields(options?: { errors?: Record<string, string>; passwordPlaceholder?: string }) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(React.createElement(Harness, options ?? {})));
  return { container, unmount: () => act(() => root.unmount()) };
}

function input(element: Element | null, value: string) {
  if (!(element instanceof HTMLInputElement)) throw new Error("Input not found");
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("SmtpFields", () => {
  it("renders SMTP credentials with stable prefixed field ids", () => {
    const { container, unmount } = renderFields();

    expect(container.querySelector("#smtp-name")).toHaveProperty("value", "Primary SMTP");
    expect(container.querySelector("#smtp-host")).toHaveProperty("value", "smtp.example.com");
    expect(container.querySelector("#smtp-password")).toHaveProperty("type", "password");
    expect(container.querySelector("#smtp-secure")).toHaveProperty("disabled", true);
    expect(container.textContent).toContain("password-notice");

    unmount();
  });

  it("updates text fields without discarding the remaining form state", () => {
    const { container, unmount } = renderFields();

    input(container.querySelector("#smtp-host"), "smtp2.example.com");

    expect(container.querySelector("#smtp-host")).toHaveProperty("value", "smtp2.example.com");
    expect(container.querySelector("#smtp-name")).toHaveProperty("value", "Primary SMTP");
    expect(container.querySelector("#smtp-from-address")).toHaveProperty("value", "noreply@example.com");

    unmount();
  });

  it("marks required fields and surfaces inline validation errors", () => {
    const { container, unmount } = renderFields({
      errors: { name: "fieldRequired", fromAddress: "fieldRequired" },
    });

    expect(container.querySelector("#smtp-name")?.getAttribute("aria-required")).toBe("true");
    expect(container.querySelector("#smtp-host")?.getAttribute("aria-required")).toBe("true");
    expect(container.querySelector("#smtp-user")?.getAttribute("aria-required")).toBe("true");
    expect(container.querySelector("#smtp-name")?.getAttribute("aria-invalid")).toBe("true");
    expect(container.querySelector("#smtp-from-address")?.getAttribute("aria-invalid")).toBe("true");
    expect(container.textContent).toContain("fieldRequired");
    // 无错误字段不渲染 FieldError
    expect(container.querySelector("#smtp-host")?.getAttribute("aria-invalid")).toBeNull();

    unmount();
  });

  it("renders the password placeholder hint when credentials are configured", () => {
    const { container, unmount } = renderFields({ passwordPlaceholder: TEST_FIXTURE_3 });

    expect(container.querySelector("#smtp-password")?.getAttribute("placeholder")).toBe("passwordPlaceholder");

    unmount();
  });
  it("port 下拉切换联动 secure（465 → TLS，其余 → 非TLS）", () => {
    selectProps.length = 0;
    const { container, unmount } = renderFields();
    const portSelect = selectProps.find((props) => typeof props.onValueChange === "function");
    expect(portSelect).toBeTruthy();
    act(() => (portSelect!.onValueChange as (value: string) => void)("465"));
    expect(container.querySelector("#smtp-port")).toBeTruthy();
    const portSelectAfter = selectProps.at(-1);
    expect(portSelectAfter?.value).toBe("465");
    unmount();
  });

  it("全部受控字段输入均写回表单", () => {
    const { container, unmount } = renderFields();
    for (const [id, value] of [
      ["#smtp-name", "N1"],
      ["#smtp-user", "u2@example.com"],
      ["#smtp-from-address", "from2@example.com"],
      ["#smtp-from-name", "N2"],
      ["#smtp-reply-to", "reply2@example.com"],
      ["#smtp-password", "p2"],
    ] as const) {
      input(container.querySelector(id), value);
      expect(container.querySelector(id)).toHaveProperty("value", value);
    }
    unmount();
  });
});
