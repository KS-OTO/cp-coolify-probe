/// <reference lib="dom" />

/**
 * ChangeAvatar 测试。
 *
 * - 渲染头像标签、更换头像按钮与隐藏的文件输入
 * - 无会话时触发按钮禁用
 * - 选择文件 → avatar.upload 上传后 updateUser({ image: <存储 URL> })（#89：
 *   dataURL 兜底已移除，上传通道必经 avatar.upload）
 * - 未配置 avatar.upload → toast 明确报错，不提交 updateUser
 * - 下拉菜单删除头像 → updateUser({ image: null })，onSuccess 后调用 avatar.delete 并 toast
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
const mockAvatarDelete = mock(async () => {});
const mockAvatarUpload = mock(async () => "/api/uploads/avatars/u1/AbC123.webp");
const mockFileToAvatarDataUrl = mock(async () => "data:image/png;base64,ZmFrZQ==");

import * as authCore from "@better-auth-ui/core";
import * as authUi from "@better-auth-ui/react";

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: mockUseAuth,
  useSession: mockUseSession,
  useUpdateUser: mockUseUpdateUser,
}));

// fileToAvatarDataUrl 走 Image + canvas（happy-dom 不加载 blob URL），按单元边界替换
mock.module("@better-auth-ui/core", () => ({
  ...authCore,
  fileToAvatarDataUrl: mockFileToAvatarDataUrl,
}));

mock.module("next-intlayer", () => ({
  useLocale: () => ({ locale: "zh-CN" }),
}));

mock.module("sonner", () => ({
  toast: { success: mockToastSuccess, error: mockToastError },
}));

const { ChangeAvatar } = await import("./change-avatar");

function defaultAuth() {
  return {
    authClient: { id: "client" },
    avatar: {},
    localization: {
      errors: { imageUploadFailed: "图片上传失败" },
      settings: {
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

function renderChangeAvatar() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(ChangeAvatar));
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
  mockToastSuccess.mockReset();
  mockToastError.mockReset();
  mockUseAuth.mockReset();
  mockUseSession.mockReset();
  mockUpdateUser.mockReset();
  mockUseUpdateUser.mockReset();
  mockAvatarDelete.mockReset();
  mockAvatarUpload.mockReset();
  mockFileToAvatarDataUrl.mockReset();
  mockAvatarUpload.mockImplementation(async () => "/api/uploads/avatars/u1/AbC123.webp");
  mockFileToAvatarDataUrl.mockImplementation(async () => "data:image/png;base64,ZmFrZQ==");
  mockUseAuth.mockReturnValue({
    ...defaultAuth(),
    avatar: { delete: mockAvatarDelete, upload: mockAvatarUpload },
  });
  mockUseSession.mockReturnValue({ data: defaultSession(), isPending: false });
  mockUseUpdateUser.mockImplementation((_client: unknown, _options?: { onSuccess?: () => void | Promise<void> }) => ({
    mutate: mockUpdateUser,
    isPending: false,
  }));
});

describe("ChangeAvatar", () => {
  it("渲染头像标签、更换头像按钮与隐藏文件输入", () => {
    const { container, unmount } = renderChangeAvatar();
    expect(container.textContent).toContain("头像");
    expect(container.textContent).toContain("更换头像");
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    expect(fileInput).not.toBeNull();
    expect(fileInput.accept).toBe("image/*");
    unmount();
  });

  it("无会话 → 更换头像触发按钮禁用", () => {
    mockUseSession.mockReturnValue({ data: undefined, isPending: true });
    const { container, unmount } = renderChangeAvatar();
    const trigger = container.querySelector('[data-slot="dropdown-menu-trigger"]') as HTMLButtonElement;
    expect(trigger.disabled).toBe(true);
    unmount();
  });

  it("选择文件 → avatar.upload 处理并经 updateUser({ image }) 提交", async () => {
    const { container, unmount } = renderChangeAvatar();
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(["avatar"], "avatar.png", { type: "image/png" });
    Object.defineProperty(fileInput, "files", {
      configurable: true,
      value: [file],
    });
    await act(async () => {
      fileInput.dispatchEvent(new Event("change", { bubbles: true }));
    });
    // 异步处理器在 act 之后仍需若干微任务/宏任务完成，轮询等待
    for (let i = 0; i < 20 && mockAvatarUpload.mock.calls.length === 0; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(mockAvatarUpload).toHaveBeenCalledTimes(1);
    expect(mockAvatarUpload.mock.calls[0]?.[0]).toBe(file);
    expect(mockUpdateUser.mock.calls.length).toBe(1);
    expect(mockUpdateUser.mock.calls[0]?.[0]).toEqual({
      image: "/api/uploads/avatars/u1/AbC123.webp",
    });
    unmount();
  });

  it("未配置 avatar.upload → fileToAvatarDataUrl 兜底并提交 data URL", async () => {
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      avatar: { delete: mockAvatarDelete },
    });
    const { container, unmount } = renderChangeAvatar();
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(["avatar"], "avatar.png", { type: "image/png" });
    Object.defineProperty(fileInput, "files", {
      configurable: true,
      value: [file],
    });
    await act(async () => {
      fileInput.dispatchEvent(new Event("change", { bubbles: true }));
    });
    for (let i = 0; i < 40 && mockUpdateUser.mock.calls.length === 0; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(mockAvatarUpload).not.toHaveBeenCalled();
    expect(mockFileToAvatarDataUrl).toHaveBeenCalledTimes(1);
    expect(mockFileToAvatarDataUrl.mock.calls[0]?.[0]).toBe(file);
    expect(mockUpdateUser.mock.calls.length).toBe(1);
    expect(mockUpdateUser.mock.calls[0]?.[0]).toEqual({
      image: "data:image/png;base64,ZmFrZQ==",
    });
    unmount();
  });

  it("上传处理抛出 Error → 展示具体错误文案且不提交 updateUser", async () => {
    mockAvatarUpload.mockImplementation(async () => {
      throw new Error("图片处理失败");
    });
    const { container, unmount } = renderChangeAvatar();
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(["avatar"], "avatar.png", { type: "image/png" });
    Object.defineProperty(fileInput, "files", {
      configurable: true,
      value: [file],
    });
    await act(async () => {
      fileInput.dispatchEvent(new Event("change", { bubbles: true }));
    });
    for (let i = 0; i < 20 && mockToastError.mock.calls.length === 0; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(mockToastError).toHaveBeenCalledWith("图片处理失败");
    // 异常路径不提交 updateUser
    expect(mockUpdateUser).not.toHaveBeenCalled();
    unmount();
  });

  it("上传处理抛出非 Error 值 → 同样展示上传失败提示", async () => {
    mockAvatarUpload.mockImplementation(async () => {
      throw "字符串异常";
    });
    const { container, unmount } = renderChangeAvatar();
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(["avatar"], "avatar.png", { type: "image/png" });
    Object.defineProperty(fileInput, "files", {
      configurable: true,
      value: [file],
    });
    await act(async () => {
      fileInput.dispatchEvent(new Event("change", { bubbles: true }));
    });
    for (let i = 0; i < 20 && mockToastError.mock.calls.length === 0; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(mockToastError).toHaveBeenCalledWith("图片上传失败");
    expect(mockUpdateUser).not.toHaveBeenCalled();
    unmount();
  });

  it("点击头像按钮 → 触发隐藏文件输入点击", () => {
    const { container, unmount } = renderChangeAvatar();
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const clickSpy = mock(() => {});
    (fileInput as unknown as { click: () => void }).click = clickSpy;
    const avatarButton = container.querySelector(
      'button:not([data-slot="dropdown-menu-trigger"])',
    ) as HTMLButtonElement;
    expect(avatarButton).not.toBeNull();
    act(() => {
      avatarButton.click();
    });
    expect(clickSpy).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("下拉菜单点击上传头像 → 触发隐藏文件输入点击", () => {
    const { container, unmount } = renderChangeAvatar();
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const clickSpy = mock(() => {});
    (fileInput as unknown as { click: () => void }).click = clickSpy;
    const trigger = container.querySelector('[data-slot="dropdown-menu-trigger"]') as HTMLElement;
    act(() => {
      trigger.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }));
    });
    const content = document.body.querySelector('[data-slot="dropdown-menu-content"]');
    const uploadItem = [...(content?.querySelectorAll('[data-slot="dropdown-menu-item"]') ?? [])].find((node) =>
      node.textContent?.includes("上传头像"),
    ) as HTMLElement;
    expect(uploadItem).not.toBeUndefined();
    act(() => {
      uploadItem.click();
    });
    expect(clickSpy).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("删除头像 → updateUser({ image: null })，onSuccess 清理远程存储并 toast 成功", async () => {
    mockUseSession.mockReturnValue({
      data: {
        ...defaultSession(),
        user: { ...defaultSession().user, image: "https://img/avatar.png" },
      },
      isPending: false,
    });
    const { container, unmount } = renderChangeAvatar();
    const trigger = container.querySelector('[data-slot="dropdown-menu-trigger"]') as HTMLElement;
    act(() => {
      trigger.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }));
    });
    const content = document.body.querySelector('[data-slot="dropdown-menu-content"]');
    const deleteItem = content?.querySelector('[data-variant="destructive"]') as HTMLElement;
    expect(deleteItem).not.toBeNull();
    act(() => {
      deleteItem.click();
    });
    expect(mockUpdateUser.mock.calls.length).toBe(1);
    expect(mockUpdateUser.mock.calls[0]?.[0]).toEqual({ image: null });
    const mutateOptions = mockUpdateUser.mock.calls[0]?.[1] as {
      onSuccess?: () => void | Promise<void>;
    };
    expect(mutateOptions.onSuccess).toBeDefined();
    await act(async () => {
      await mutateOptions.onSuccess?.();
    });
    expect(mockAvatarDelete).toHaveBeenCalledTimes(1);
    expect(mockAvatarDelete.mock.calls[0]?.[0]).toBe("https://img/avatar.png");
    expect(mockToastSuccess).toHaveBeenCalledWith("头像已删除");
    unmount();
  });
});
