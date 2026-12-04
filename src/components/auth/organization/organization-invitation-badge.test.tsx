/// <reference lib="dom" />

/**
 * OrganizationInvitationBadge（待处理邀请角标，A-31）测试。
 *
 * - 未验证邮箱：不发请求、不渲染（官方端点对未验证邮箱返回 FORBIDDEN）
 * - 已验证 + 有 pending：渲染入口与计数角标，链接走 locale 前缀
 * - 已验证 + 无 pending：不渲染（常驻入口在主菜单，不重复占位）
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import * as orgHooks from "@better-auth-ui/react/plugins/organization";
import { createRoot } from "react-dom/client";

let sessionData: { user: { id: string; email: string; emailVerified: boolean } } | null = {
  user: { id: "u1", email: "a@b.test", emailVerified: true },
};
let invitations: { id: string }[] = [{ id: "inv-1" }, { id: "inv-2" }];
let enabledFlag: boolean | undefined;
const mockGetLocalizedUrl = mock((path: string, locale: string) => `/${locale}${path}`);

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({ authClient: {} }),
  useSession: () => ({ data: sessionData, isPending: false }),
}));

mock.module("@better-auth-ui/react/plugins/organization", () => ({
  ...orgHooks,
  useListUserInvitations: (_client: unknown, options?: { enabled?: boolean }) => {
    enabledFlag = options?.enabled;
    return { data: invitations, isPending: false };
  },
}));

mock.module("intlayer", () => ({ getLocalizedUrl: mockGetLocalizedUrl }));

import { SidebarProvider } from "@/components/ui/sidebar";

import { OrganizationInvitationBadge } from "./organization-invitation-badge";

afterEach(() => {
  document.body.innerHTML = "";
  sessionData = { user: { id: "u1", email: "a@b.test", emailVerified: true } };
  invitations = [{ id: "inv-1" }];
  enabledFlag = undefined;
  mockGetLocalizedUrl.mockClear();
});

/**
 * 渲染角标并返回容器（SidebarMenuButton 需 SidebarProvider 上下文）。
 *
 * @param props - 组件入参
 * @returns 容器元素
 */
function render(props: { label: string; locale?: string } = { label: "组织与邀请" }) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      React.createElement(
        SidebarProvider,
        null,
        React.createElement(OrganizationInvitationBadge, {
          label: props.label,
          locale: props.locale ?? "zh-CN",
        }),
      ),
    );
  });
  return container;
}

describe("OrganizationInvitationBadge", () => {
  it("已验证邮箱且有待处理邀请：渲染入口与计数角标", () => {
    invitations = [{ id: "inv-1" }, { id: "inv-2" }];
    const container = render();

    expect(container.querySelector('[data-testid="organization-invitation-badge"]')).not.toBeNull();
    expect(container.textContent).toContain("组织与邀请");
    expect(container.textContent).toContain("2");
    expect(container.querySelector("a")?.getAttribute("href")).toBe("/zh-CN/dashboard/settings/organizations");
    expect(enabledFlag).toBe(true);
  });

  it("无待处理邀请：不渲染", () => {
    invitations = [];
    const container = render();
    expect(container.querySelector('[data-testid="organization-invitation-badge"]')).toBeNull();
  });

  it("未验证邮箱：查询被关闭且不渲染（避免官方 403 噪音）", () => {
    sessionData = { user: { id: "u1", email: "a@b.test", emailVerified: false } };
    invitations = [{ id: "inv-1" }];
    const container = render();

    expect(enabledFlag).toBe(false);
    expect(container.querySelector('[data-testid="organization-invitation-badge"]')).toBeNull();
  });

  it("会话未就绪（data 为空）：不渲染角标", () => {
    sessionData = null;
    const container = render();
    expect(container.querySelector('[data-testid="organization-invitation-badge"]')).toBeNull();
  });
});
