/// <reference lib="dom" />

/**
 * UserView 测试。
 *
 * - 渲染主标签（displayUsername/name/email 优先级）+ email 副标题
 * - hideSubtitle 隐藏副标题；无主标签时副标题不显示
 * - user prop 优先于 session 用户
 * - isPending/session 加载中且无 user prop → Skeleton 占位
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
const { UserView } = await import("./user-view");

function defaultAuth() {
  return { authClient: { id: "client" } };
}

function renderUserView(
  props: {
    className?: string | undefined;
    isPending?: boolean;
    hideSubtitle?: boolean;
    user?: { name?: string; email?: string; username?: string | null; displayUsername?: string | null };
  } = {},
) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(UserView, props));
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
  session = null;
  mockUseAuth.mockReset();
  mockUseSession.mockReset();
  mockUseAuth.mockReturnValue(defaultAuth());
  mockUseSession.mockImplementation(() => ({ data: session, isPending: false }));
});

describe("UserView", () => {
  it("渲染名字 + email 副标题", () => {
    session = { user: { name: "张三", email: "zhang@example.com" } };
    const { container, unmount } = renderUserView();
    expect(container.textContent).toContain("张三");
    expect(container.textContent).toContain("zhang@example.com");
    unmount();
  });

  it("displayUsername 优先于 name 作为主标签", () => {
    const { container, unmount } = renderUserView({
      user: {
        name: "张三",
        displayUsername: "@zhangsan",
        email: "zhang@example.com",
      },
    });
    // 主标签（font-medium 文本行）为 displayUsername，而非 name；
    // 头像 fallback 仍按 name 生成 initials，故只断言主标签内容
    expect(container.querySelector('span[class*="font-medium"]')?.textContent).toBe("@zhangsan");
    // 有主标签时副标题仍显示 email
    expect(container.textContent).toContain("zhang@example.com");
    unmount();
  });

  it("hideSubtitle → 隐藏 email 副标题", () => {
    const { container, unmount } = renderUserView({
      hideSubtitle: true,
      user: { name: "张三", email: "zhang@example.com" },
    });
    expect(container.textContent).toContain("张三");
    expect(container.textContent).not.toContain("zhang@example.com");
    unmount();
  });

  it("只有 email 时作为主标签，不渲染重复副标题", () => {
    const { container, unmount } = renderUserView({
      user: { email: "only@example.com" },
    });
    expect(container.textContent).toContain("only@example.com");
    // 主标签与副标题同源 → 只出现一次
    expect(container.textContent?.split("only@example.com").length).toBe(2);
    unmount();
  });

  it("user prop 优先于 session 用户", () => {
    session = { user: { name: "Session User", email: "s@example.com" } };
    const { container, unmount } = renderUserView({
      user: { name: "Prop User", email: "p@example.com" },
    });
    expect(container.textContent).toContain("Prop User");
    expect(container.textContent).not.toContain("Session User");
    unmount();
  });

  it("isPending 且无 user → Skeleton 占位", () => {
    const { container, unmount } = renderUserView({ isPending: true });
    const skeletons = container.querySelectorAll('[data-slot="skeleton"]');
    expect(skeletons.length).toBeGreaterThanOrEqual(2);
    expect(container.textContent).not.toContain("zhang@example.com");
    unmount();
  });

  it("无 session 无 user → 渲染头像图标与空标签", () => {
    const { container, unmount } = renderUserView();
    expect(container.querySelector('[data-slot="avatar"]')).not.toBeNull();
    expect(container.querySelector('[data-slot="avatar-fallback"] svg')).not.toBeNull();
    unmount();
  });
});
