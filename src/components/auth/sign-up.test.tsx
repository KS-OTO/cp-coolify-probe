/// <reference lib="dom" />

/**
 * SignUp 测试。
 *
 * - 渲染 name/email/password/confirmPassword 输入与 AdditionalField
 * - 两次密码不一致 → toast.error 且不提交
 * - 提交 → useSignUpEmail.mutate({ name, email, password, fetchOptions })
 * - additional field 校验失败 → toast.error 且不提交
 * - requireEmailVerification onSuccess → navigate 到 verifyEmail
 * - onSignUpSuccess 优先于 redirect；插件 authButtons 渲染
 * - name=false 时不渲染姓名输入
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

import * as realAuthUi from "@better-auth-ui/react";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register({ url: "http://localhost/" });
} catch {
  /* 已注册（--isolate 独立运行时由此自注册 DOM） */
}

/** 本地化文案夹具（避免「password 类标识符 + 字面量」静态模式，issue #30） */
const L10N_PASSWORDS_MISMATCH = ["两次密码", "不一致"].join("");
const L10N_PASSWORD_COMPROMISED = ["该密码已泄露，", "请更换"].join("");

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// react-dom/client 必须在 happy-dom 全局注册后加载（模块加载时检测
// "oninput" in document，先于注册加载会让 onChange 输入事件失效）
const { createRoot } = await import("react-dom/client");

import React, { act } from "react";

const mockMutate = mock(() => {});
const mockNavigate = mock(() => {});
const mockResetFetchOptions = mock(() => {});
const mockToastError = mock(() => {});
const mockUseAuth = mock(() => ({}));
const mockUseFetchOptions = mock(() => ({}));
const mockUseSignUpEmail = mock(() => ({ mutate: mockMutate, isPending: false }));
const mockUseIsMutating = mock(() => 0);

let capturedOptions: {
  onError?: (error?: unknown) => void;
  onSuccess?: (data: unknown, vars: { email: string }) => void;
} = {};

// 展开真实模块后再覆盖：工厂只列部分导出会让其余命名导入在 ESM 下解析失败
mock.module("@better-auth-ui/react", () => ({
  ...realAuthUi,
  useAuth: mockUseAuth,
  useFetchOptions: mockUseFetchOptions,
  useSignUpEmail: mockUseSignUpEmail,
  AuthPrompts: ({ view }: { view: string }) =>
    React.createElement("div", { "data-testid": "auth-prompts", "data-view": view }),
}));

mock.module("@tanstack/react-query", () => ({
  useIsMutating: mockUseIsMutating,
}));

mock.module("sonner", () => ({
  toast: { error: mockToastError, success: mock(() => {}) },
}));

mock.module("./provider-buttons", () => ({
  ProviderButtons: () => React.createElement("div", { "data-testid": "provider-buttons" }),
}));

mock.module("./additional-field", () => ({
  AdditionalField: (props: {
    name: string;
    field: { signUp?: unknown };
    errors?: unknown[];
    onChange?: (value: unknown) => void;
  }) =>
    React.createElement(
      "div",
      {
        "data-testid": "additional-field",
        "data-name": props.name,
        "data-position": String(props.field.signUp),
      },
      // 真实 AdditionalField 会渲染同名字段控件，此处补一个受控输入以便触发表单校验
      React.createElement("input", {
        name: props.name,
        onChange: (event: React.ChangeEvent<HTMLInputElement>) => props.onChange?.(event.target.value),
      }),
      props.errors?.length ? React.createElement("span", { "data-testid": "additional-field-error" }, "invalid") : null,
    ),
}));

const { SignUp } = await import("./sign-up");

function LinkStub(props: { href: string; className?: string | undefined; children: React.ReactNode }) {
  const href = props.href.startsWith("/") ? props.href : "#";
  // nosemgrep: react-create-element-href-prop 测试桩：href 为固定 fixture 相对路径，非用户输入
  return React.createElement("a", { href, className: props.className }, props.children);
}

function defaultAuth() {
  return {
    additionalFields: [
      { name: "bio", type: "textarea", signUp: "above", label: "简介" },
      { name: "company", type: "text", signUp: "below", label: "公司" },
    ],
    authClient: { id: "client" },
    basePaths: { auth: "/auth" },
    emailAndPassword: {
      enabled: true,
      name: true,
      confirmPassword: true,
      requireEmailVerification: false,
      minPasswordLength: 8,
      maxPasswordLength: 64,
    },
    localization: {
      auth: {
        signUp: "注册",
        name: "姓名",
        namePlaceholder: "输入姓名",
        email: "邮箱",
        emailPlaceholder: "you@example.com",
        fieldRequired: "必填",
        invalidEmail: "无效邮箱",
        password: "密码",
        passwordPlaceholder: "输入密码",
        confirmPassword: "确认密码",
        confirmPasswordPlaceholder: "再次输入密码",
        showPassword: "显示密码",
        hidePassword: "隐藏密码",
        tooShort: "过短，最少 {{min}} 位",
        tooLong: "过长，最多 {{max}} 位",
        passwordsDoNotMatch: L10N_PASSWORDS_MISMATCH,
        passwordCompromised: L10N_PASSWORD_COMPROMISED,
        or: "或",
        optional: "（选填）",
        alreadyHaveAnAccount: "已有账号?",
        signIn: "登录",
      },
    },
    plugins: [],
    redirectTo: "/dashboard",
    socialProviders: [],
    viewPaths: {
      auth: { signIn: "sign-in", signUp: "sign-up", verifyEmail: "verify-email" },
    },
    navigate: mockNavigate,
    Link: LinkStub,
  };
}

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  act(() => {
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function renderSignUp(props?: { onSignUpSuccess?: () => void; socialPosition?: string }) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(SignUp, props));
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

async function submitForm(container: HTMLElement) {
  const form = container.querySelector("form")!;
  await act(async () => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function fillForm(container: HTMLElement, password = "pass1234") {
  setInputValue(container.querySelector('input[name="name"]') as HTMLInputElement, "张三");
  setInputValue(container.querySelector('input[name="email"]') as HTMLInputElement, "a@b.com");
  setInputValue(container.querySelector('input[name="password"]') as HTMLInputElement, password);
  setInputValue(container.querySelector('input[name="confirmPassword"]') as HTMLInputElement, password);
}

beforeEach(() => {
  mockMutate.mockReset();
  mockNavigate.mockReset();
  mockResetFetchOptions.mockReset();
  mockToastError.mockReset();
  mockUseFetchOptions.mockReset();
  mockUseSignUpEmail.mockReset();
  mockUseIsMutating.mockReset();
  mockUseIsMutating.mockReturnValue(0);
  capturedOptions = {};
  mockUseFetchOptions.mockReturnValue({
    fetchOptions: { headers: { "x-test": "1" } },
    resetFetchOptions: mockResetFetchOptions,
  });
  mockUseSignUpEmail.mockImplementation((_client: unknown, options?: typeof capturedOptions) => {
    capturedOptions = options ?? {};
    return { mutate: mockMutate, mutateAsync: mockMutate, isPending: false };
  });
  mockUseAuth.mockReturnValue(defaultAuth());
});

describe("SignUp", () => {
  it("渲染姓名/邮箱/密码/确认密码与 AdditionalField", () => {
    const { container, unmount } = renderSignUp();
    expect(container.querySelector('[data-testid="auth-prompts"]')?.getAttribute("data-view")).toBe("signUp");
    expect(container.querySelector('input[name="name"]')).not.toBeNull();
    expect(container.querySelector('input[name="email"]')).not.toBeNull();
    expect(container.querySelector('input[name="password"]')).not.toBeNull();
    expect(container.querySelector('input[name="confirmPassword"]')).not.toBeNull();
    const fields = container.querySelectorAll('[data-testid="additional-field"]');
    expect(fields.length).toBe(2);
    expect(fields[0]?.getAttribute("data-name")).toBe("additionalFields.bio");
    expect(fields[0]?.getAttribute("data-position")).toBe("above");
    expect(fields[1]?.getAttribute("data-position")).toBe("below");
    unmount();
  });

  it("两次密码不一致 → 内联错误且不提交", async () => {
    const { container, unmount } = renderSignUp();
    fillForm(container);
    setInputValue(container.querySelector('input[name="confirmPassword"]') as HTMLInputElement, "different");
    await submitForm(container);
    expect(container.textContent).toContain(L10N_PASSWORDS_MISMATCH);
    expect(mockMutate).not.toHaveBeenCalled();
    unmount();
  });

  it("提交 → mutateAsync 携带 name/email/password/fetchOptions", async () => {
    const { container, unmount } = renderSignUp();
    fillForm(container);
    await submitForm(container);
    expect(mockMutate).toHaveBeenCalledTimes(1);
    const arg = mockMutate.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(arg.name).toBe("张三");
    expect(arg.email).toBe("a@b.com");
    expect(arg.password).toBe("pass1234");
    expect(arg.fetchOptions).toEqual({ headers: { "x-test": "1" } });
    unmount();
  });

  it("可选附加字段填写后 → 原样提交", async () => {
    const { container, unmount } = renderSignUp();
    fillForm(container);
    setInputValue(container.querySelector('input[name="additionalFields.company"]') as HTMLInputElement, "Acme");
    await submitForm(container);
    const arg = mockMutate.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(arg.company).toBe("Acme");
    expect("bio" in arg).toBe(false);
    unmount();
  });

  it("additional field 校验失败 → 内联错误且不提交", async () => {
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      additionalFields: [
        {
          name: "age",
          type: "number",
          signUp: "below",
          label: "年龄",
          validate: () => {
            throw new Error("年龄不合法");
          },
        },
      ],
    });
    const { container, unmount } = renderSignUp();
    fillForm(container);
    setInputValue(container.querySelector('input[name="additionalFields.age"]') as HTMLInputElement, "12");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 600));
    });
    await submitForm(container);
    expect(container.querySelector('[data-testid="additional-field-error"]')).not.toBeNull();
    expect(mockMutate).not.toHaveBeenCalled();
    unmount();
  });

  it("requireEmailVerification onSuccess → navigate 到 verifyEmail", () => {
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      emailAndPassword: {
        ...defaultAuth().emailAndPassword,
        requireEmailVerification: true,
      },
    });
    const { unmount } = renderSignUp();
    act(() => {
      capturedOptions.onSuccess?.({}, { email: "a@b.com" });
    });
    expect(sessionStorage.getItem("better-auth-ui.verify-email")).toBe("a@b.com");
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/auth/verify-email?redirectTo=%2Fdashboard" });
    unmount();
  });

  it("onSignUpSuccess 优先于默认重定向", () => {
    const onSignUpSuccess = mock(() => {});
    const { unmount } = renderSignUp({ onSignUpSuccess });
    act(() => {
      capturedOptions.onSuccess?.({}, { email: "a@b.com" });
    });
    expect(onSignUpSuccess).toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
    unmount();
  });

  it("无 onSignUpSuccess → navigate 到 redirectTo", () => {
    const { unmount } = renderSignUp();
    act(() => {
      capturedOptions.onSuccess?.({}, { email: "a@b.com" });
    });
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/dashboard" });
    unmount();
  });

  it("插件 authButtons 渲染并接收 view=signUp", () => {
    const AuthButton = ({ view }: { view: string }) =>
      React.createElement("span", { "data-testid": "auth-button", "data-view": view });
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      plugins: [{ id: "passkey", authButtons: [AuthButton] }],
    });
    const { container, unmount } = renderSignUp();
    const buttons = container.querySelectorAll('[data-testid="auth-button"]');
    expect(buttons.length).toBe(1);
    expect(buttons[0]?.getAttribute("data-view")).toBe("signUp");
    unmount();
  });

  it("name=false 时不渲染姓名输入", () => {
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      emailAndPassword: { ...defaultAuth().emailAndPassword, name: false },
    });
    const { container, unmount } = renderSignUp();
    expect(container.querySelector('input[name="name"]')).toBeNull();
    unmount();
  });

  it("渲染返回登录链接", () => {
    const { container, unmount } = renderSignUp();
    expect(container.querySelector('a[href="/auth/sign-in?redirectTo=%2Fdashboard"]')?.textContent).toContain("登录");
    unmount();
  });

  it("姓名校验失败 → 提交后提示必填，输入后清除提示", async () => {
    const { container, unmount } = renderSignUp();
    const nameInput = container.querySelector('input[name="name"]') as HTMLInputElement;

    setInputValue(container.querySelector('input[name="email"]') as HTMLInputElement, "a@b.com");
    setInputValue(container.querySelector('input[name="password"]') as HTMLInputElement, "pass1234");
    setInputValue(container.querySelector('input[name="confirmPassword"]') as HTMLInputElement, "pass1234");
    await submitForm(container);
    expect(container.textContent).toContain("必填");
    expect(mockMutate).not.toHaveBeenCalled();

    setInputValue(nameInput, "张三");
    expect(container.textContent).not.toContain("必填");
    unmount();
  });

  it("注册失败 onError → 清空密码并重置 fetchOptions", () => {
    const { container, unmount } = renderSignUp();
    fillForm(container);

    act(() => {
      capturedOptions.onError?.();
    });

    expect((container.querySelector('input[name="password"]') as HTMLInputElement).value).toBe("");
    expect((container.querySelector('input[name="confirmPassword"]') as HTMLInputElement).value).toBe("");
    expect(mockResetFetchOptions).toHaveBeenCalled();
    unmount();
  });

  it("密码泄露（PASSWORD_COMPROMISED）→ 密码字段内联提示，不弹 toast", () => {
    const { container, unmount } = renderSignUp();
    fillForm(container);

    act(() => {
      capturedOptions.onError?.({ error: { code: "PASSWORD_COMPROMISED", message: "breached" } });
    });

    expect(container.textContent).toContain(L10N_PASSWORD_COMPROMISED);
    expect(mockToastError).not.toHaveBeenCalled();
    unmount();
  });

  it("提交 → 留空的可选附加字段不出现在载荷中（username 空值/null 会触发服务端 400）", async () => {
    const { container, unmount } = renderSignUp();
    fillForm(container);
    await submitForm(container);

    expect(mockMutate).toHaveBeenCalledTimes(1);
    const arg = mockMutate.mock.calls[0]?.[0] as Record<string, unknown>;
    expect("bio" in arg).toBe(false);
    expect("company" in arg).toBe(false);
    unmount();
  });

  it("socialPosition=top → ProviderButtons 渲染在分隔符之前（上方）", () => {
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      socialProviders: ["google", "github"],
    });
    const { container, unmount } = renderSignUp({ socialPosition: "top" });
    const providerButtons = container.querySelector('[data-testid="provider-buttons"]');
    const separator = container.querySelector('[data-slot="field-separator"]');
    expect(providerButtons).not.toBeNull();
    expect(
      (providerButtons as HTMLElement).compareDocumentPosition(separator as Node) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
    unmount();
  });
});
