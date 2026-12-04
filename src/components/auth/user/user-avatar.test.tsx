/// <reference lib="dom" />

/**
 * UserAvatar 测试。
 *
 * - 有用户无图片 → fallback 显示用户名/名字/邮箱前两位大写首字母
 * - 有图片（window.Image 探测成功）→ AvatarImage 渲染 src/alt
 * - isPending/session 加载中且无 user prop → Skeleton，不渲染头像
 * - 无 session 无 user → fallback 渲染默认图标（User2）
 * - 显式 fallback prop 优先于 initials
 * - user prop 优先于 session 用户
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const mockUseAuth = mock(() => ({}));
const mockUseSession = mock(() => ({ data: null, isPending: false }));

let session: { user: { name: string; email: string } } | null = null;

mock.module("@better-auth-ui/react", () => ({
  useAuth: mockUseAuth,
  useSession: mockUseSession,
}));

// mock.module 必须在模块加载前注册，故动态导入被测组件。
const { UserAvatar } = await import("./user-avatar");

function defaultAuth() {
  return { authClient: { id: "client" } };
}

function renderUserAvatar(
  props: {
    className?: string | undefined;
    fallback?: React.ReactNode;
    isPending?: boolean;
    user?: { name?: string; email?: string; image?: string; username?: string | null; displayUsername?: string | null };
  } = {},
) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(UserAvatar, props));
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

// radix 通过 window.Image 探测图片加载状态：complete + naturalWidth>0 → loaded。
function withLoadedImage(fn: () => void) {
  const ImageWindow = window as unknown as { Image: typeof window.Image };
  const RealImage = window.Image;
  class LoadedImage {
    complete = true;
    naturalWidth = 100;
    crossOrigin: string | null = null;
    referrerPolicy = "";
    addEventListener() {}
    removeEventListener() {}
    set src(_v: string) {}
    get src() {
      return "";
    }
  }
  ImageWindow.Image = LoadedImage;
  try {
    fn();
  } finally {
    ImageWindow.Image = RealImage;
  }
}

beforeEach(() => {
  session = null;
  mockUseAuth.mockReset();
  mockUseSession.mockReset();
  mockUseAuth.mockReturnValue(defaultAuth());
  mockUseSession.mockImplementation(() => ({ data: session, isPending: false }));
});

describe("UserAvatar", () => {
  it("有用户无图片 → fallback 显示名字前两位大写", () => {
    const { container, unmount } = renderUserAvatar({
      user: { name: "John Doe", email: "john@example.com" },
    });
    const fallback = container.querySelector('[data-slot="avatar-fallback"]');
    expect(fallback).not.toBeNull();
    expect(fallback?.textContent).toContain("JO");
    unmount();
  });

  it("username 优先于 name 生成 initials；邮箱兜底", () => {
    const username = renderUserAvatar({
      user: { username: "zh", name: "John Doe", email: "john@example.com" },
    });
    expect(username.container.querySelector('[data-slot="avatar-fallback"]')?.textContent).toContain("ZH");
    username.unmount();

    const emailOnly = renderUserAvatar({ user: { email: "a@b.com" } });
    expect(emailOnly.container.querySelector('[data-slot="avatar-fallback"]')?.textContent).toContain("A@");
    emailOnly.unmount();
  });

  it("有图片且加载成功 → AvatarImage 渲染 src/alt", () => {
    withLoadedImage(() => {
      const { container, unmount } = renderUserAvatar({
        user: { name: "John Doe", email: "john@example.com", image: "https://example.com/a.png" },
      });
      const img = container.querySelector('[data-slot="avatar-image"]') as HTMLImageElement | null;
      expect(img).not.toBeNull();
      expect(img?.getAttribute("src")).toBe("https://example.com/a.png");
      expect(img?.getAttribute("alt")).toBe("John Doe");
      unmount();
    });
  });

  it("isPending 且无 user → Skeleton，不渲染头像", () => {
    const { container, unmount } = renderUserAvatar({ isPending: true });
    expect(container.querySelector('[data-slot="skeleton"]')).not.toBeNull();
    expect(container.querySelector('[data-slot="avatar"]')).toBeNull();
    unmount();
  });

  it("session 加载中且无 user → Skeleton", () => {
    mockUseSession.mockReturnValue({ data: null, isPending: true });
    const { container, unmount } = renderUserAvatar();
    expect(container.querySelector('[data-slot="skeleton"]')).not.toBeNull();
    unmount();
  });

  it("无 session 无 user → fallback 渲染默认图标而非文本", () => {
    const { container, unmount } = renderUserAvatar();
    const fallback = container.querySelector('[data-slot="avatar-fallback"]');
    expect(fallback).not.toBeNull();
    expect(fallback?.querySelector("svg")).not.toBeNull();
    unmount();
  });

  it("显式 fallback prop 优先于 initials", () => {
    const { container, unmount } = renderUserAvatar({
      user: { name: "John Doe" },
      fallback: React.createElement("span", { "data-testid": "custom-fallback" }, "自定义"),
    });
    expect(container.querySelector('[data-testid="custom-fallback"]')).not.toBeNull();
    expect(container.querySelector('[data-slot="avatar-fallback"]')?.textContent).toContain("自定义");
    unmount();
  });

  it("无 user prop 时使用 session 用户生成 initials", () => {
    session = { user: { name: "Li Si", email: "li@example.com" } };
    const { container, unmount } = renderUserAvatar();
    expect(container.querySelector('[data-slot="avatar-fallback"]')?.textContent).toContain("LI");
    unmount();
  });
});
