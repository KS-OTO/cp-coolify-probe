/// <reference lib="dom" />

/**
 * UserProfile 测试。
 *
 * - 会话存在时渲染姓名输入框（默认值来自 session.user.name）与保存按钮
 * - 会话加载中渲染骨架且提交按钮禁用
 * - 表单提交 → useUpdateUser({ name, ...additionalFieldValues })
 * - additionalFields（如 bio）随表单提交传入 updateUser
 * - additionalField.validate 抛错 → toast.error 且不调用 updateUser
 * - updateUser onSuccess → toast.success(profileUpdatedSuccess)
 * - isPending 时提交按钮禁用并渲染 Spinner
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const mockToastSuccess = mock(() => {});
const mockToastError = mock(() => {});
const mockUseAuth = mock(() => ({}));
const mockUseSession = mock(() => ({}));
const mockUpdateUser = mock(() => {});
const mockUseUpdateUser = mock(() => ({ mutate: mockUpdateUser, isPending: false }));

let capturedUpdateOptions: { onSuccess?: () => void } = {};

import * as authUi from "@better-auth-ui/react";

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: mockUseAuth,
  useSession: mockUseSession,
  useUpdateUser: mockUseUpdateUser,
}));

// ChangeAvatar（内嵌于 UserProfile）经 next-intlayer useLocale 取降级文案
mock.module("next-intlayer", () => ({
  useLocale: () => ({ locale: "zh-CN" }),
}));

mock.module("sonner", () => ({
  toast: { success: mockToastSuccess, error: mockToastError },
}));

const { UserProfile } = await import("./user-profile");

function defaultAuth() {
  return {
    authClient: { id: "client" },
    additionalFields: [],
    avatar: { enabled: true },
    profile: { name: true },
    localization: {
      auth: { name: "姓名", fieldRequired: "该字段为必填项" },
      settings: {
        userProfile: "个人资料",
        saveChanges: "保存更改",
        profileUpdatedSuccess: "资料已更新",
        avatar: "头像",
        changeAvatar: "更换头像",
        uploadAvatar: "上传头像",
        deleteAvatar: "删除头像",
        avatarChangedSuccess: "头像已更新",
        avatarDeletedSuccess: "头像已删除",
      },
    },
  };
}

function defaultSession() {
  return {
    user: { id: "u1", name: "Alice", email: "a@b.com", image: null },
    session: { id: "s1", token: "t1" },
  };
}

function renderUserProfile() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(UserProfile));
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

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  act(() => {
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function submitForm(container: HTMLElement) {
  const form = container.querySelector("form")!;
  act(() => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}

beforeEach(() => {
  mockToastSuccess.mockReset();
  mockToastError.mockReset();
  mockUseAuth.mockReset();
  mockUseSession.mockReset();
  mockUpdateUser.mockReset();
  mockUseUpdateUser.mockReset();
  capturedUpdateOptions = {};
  mockUseAuth.mockReturnValue(defaultAuth());
  mockUseSession.mockReturnValue({ data: defaultSession(), isPending: false });
  mockUseUpdateUser.mockImplementation((_client: unknown, options?: { onSuccess?: () => void }) => {
    if (options) {
      capturedUpdateOptions = options;
    }
    return { mutate: mockUpdateUser, mutateAsync: mockUpdateUser, isPending: false };
  });
});

describe("UserProfile", () => {
  it("渲染标题、姓名输入框（默认值来自会话）与保存按钮", () => {
    const { container, unmount } = renderUserProfile();
    expect(container.textContent).toContain("个人资料");
    const nameInput = container.querySelector('input[name="name"]') as HTMLInputElement;
    expect(nameInput).not.toBeNull();
    expect(nameInput.value).toBe("Alice");
    expect(container.querySelector('button[type="submit"]')?.textContent).toContain("保存更改");
    unmount();
  });

  it("会话加载中 → 骨架输入框且提交按钮禁用", () => {
    mockUseSession.mockReturnValue({ data: undefined, isPending: true });
    const { container, unmount } = renderUserProfile();
    expect(container.querySelector('input[name="name"]')).toBeNull();
    const submit = container.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    unmount();
  });

  it("提交 → updateUser 携带表单中的 name", async () => {
    const { container, unmount } = renderUserProfile();
    setInputValue(container.querySelector('input[name="name"]') as HTMLInputElement, "Bob");
    await act(async () => {
      submitForm(container);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(mockUpdateUser.mock.calls.length).toBe(1);
    expect(mockUpdateUser.mock.calls[0]?.[0]).toEqual({ name: "Bob" });
    unmount();
  });

  it("additionalFields（bio）随表单提交传入 updateUser", async () => {
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      additionalFields: [{ name: "bio", type: "text", label: "简介" }],
    });
    mockUseSession.mockReturnValue({
      data: { ...defaultSession(), user: { ...defaultSession().user, bio: "hi" } },
      isPending: false,
    });
    const { container, unmount } = renderUserProfile();
    const bioInput = container.querySelector('input[name="additionalFields.bio"]') as HTMLInputElement;
    expect(bioInput).not.toBeNull();
    setInputValue(bioInput, "new bio");
    setInputValue(container.querySelector('input[name="name"]') as HTMLInputElement, "Bob");
    await act(async () => {
      submitForm(container);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const args = mockUpdateUser.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(args.name).toBe("Bob");
    expect(args.bio).toBe("new bio");
    unmount();
  });

  it("additionalField.validate 失败 → 内联校验错误且不调用 updateUser", async () => {
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      additionalFields: [
        {
          name: "bio",
          type: "text",
          label: "简介",
          validate: () => {
            throw new Error("bio 太长");
          },
          validateDebounceMs: 0,
        },
      ],
    });
    const { container, unmount } = renderUserProfile();
    setInputValue(container.querySelector('input[name="additionalFields.bio"]') as HTMLInputElement, "too long");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(container.textContent).toContain("bio 太长");
    expect(mockUpdateUser).not.toHaveBeenCalled();
    unmount();
  });

  it("updateUser onSuccess → toast.success(profileUpdatedSuccess)", () => {
    renderUserProfile();
    expect(capturedUpdateOptions.onSuccess).toBeDefined();
    act(() => {
      capturedUpdateOptions.onSuccess?.();
    });
    expect(mockToastSuccess).toHaveBeenCalledWith("资料已更新");
  });

  it("isPending 时提交按钮禁用（aria-disabled）", () => {
    mockUseUpdateUser.mockReturnValue({ mutate: mockUpdateUser, mutateAsync: mockUpdateUser, isPending: true });
    const { container, unmount } = renderUserProfile();
    const submit = container.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    expect(submit.getAttribute("aria-disabled")).toBe("true");
    unmount();
  });

  it("姓名清空提交 → 必填校验错误内联展示，输入后清除", async () => {
    const { container, unmount } = renderUserProfile();
    const nameInput = container.querySelector('input[name="name"]') as HTMLInputElement;
    setInputValue(nameInput, "");
    await act(async () => {
      submitForm(container);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(container.textContent).toContain("该字段为必填项");
    expect(mockUpdateUser).not.toHaveBeenCalled();
    setInputValue(nameInput, "Bob");
    expect(container.textContent).not.toContain("该字段为必填项");
    unmount();
  });

  it("无会话时 additionalFields：hidden 字段不渲染，普通字段渲染骨架", () => {
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      additionalFields: [
        { name: "bio", type: "text", label: "简介" },
        { name: "secret", type: "text", inputType: "hidden", label: "密钥" },
      ],
    });
    mockUseSession.mockReturnValue({ data: undefined, isPending: true });
    const { container, unmount } = renderUserProfile();
    // 骨架数 = UserAvatar(isPending) + 姓名 + bio；hidden 字段（secret）不渲染
    const skeletons = container.querySelectorAll('[data-slot="skeleton"]');
    expect(skeletons.length).toBe(3);
    unmount();
  });

  it("additionalField.profile = false → 不在资料表单渲染该字段", () => {
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      additionalFields: [{ name: "role", type: "text", label: "角色", profile: false }],
    });
    const { container, unmount } = renderUserProfile();
    expect(container.querySelector('input[name="role"]')).toBeNull();
    unmount();
  });
});
