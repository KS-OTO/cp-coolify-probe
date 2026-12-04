/// <reference lib="dom" />

/**
 * 用户详情展示原语单测（`user-detail-primitives.tsx`）：
 * 徽章文案与配色、语义信息卡、OAuth 绑定表（空态/多行）。
 */
import { afterEach, describe, expect, it } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const {
  InfoCard,
  InfoField,
  renderAccountStatusBadge,
  renderBannedBadge,
  renderMustChangeBadge,
  renderOauthTable,
  renderRoleBadge,
  renderTwoFactorBadge,
  renderVerifiedBadge,
} = await import("./user-detail-primitives");

afterEach(() => {
  document.body.innerHTML = "";
});

const LABELS = {
  verified: "已验证",
  unverified: "未验证",
  statusBanned: "已封禁",
  statusPendingEmail: "待邮箱验证",
  statusActive: "正常",
  twoFactorEnabled: "已启用",
  twoFactorDisabled: "未启用",
  mustChangePasswordYes: "需改密",
  mustChangePasswordNo: "无需改密",
  oauthEmpty: "暂无绑定",
  colProvider: "提供方",
  colAccountId: "账号 ID",
  colLinkedAt: "绑定时间",
};

/** 渲染任意节点并返回容器文本。 */
function renderText(node: React.ReactNode): string {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(React.Fragment, null, node));
  });
  const text = container.textContent ?? "";
  act(() => root.unmount());
  container.remove();
  return text;
}

describe("徽章渲染", () => {
  it("邮箱验证/未验证切换文案", () => {
    expect(renderText(renderVerifiedBadge(true, LABELS))).toBe("已验证");
    expect(renderText(renderVerifiedBadge(false, LABELS))).toBe("未验证");
  });

  it("封禁/待验证/正常三态文案", () => {
    expect(renderText(renderBannedBadge(true, LABELS))).toBe("已封禁");
    expect(renderText(renderBannedBadge(false, LABELS))).toBe("正常");
    expect(renderText(renderAccountStatusBadge(false, false, LABELS))).toBe("待邮箱验证");
    expect(renderText(renderAccountStatusBadge(false, true, LABELS))).toBe("正常");
    expect(renderText(renderAccountStatusBadge(true, false, LABELS))).toBe("已封禁");
  });

  it("twoFactor 与强制改密文案随布尔切换", () => {
    expect(renderText(renderTwoFactorBadge(true, LABELS))).toBe("已启用");
    expect(renderText(renderTwoFactorBadge(false, LABELS))).toBe("未启用");
    expect(renderText(renderMustChangeBadge(true, LABELS))).toBe("需改密");
    expect(renderText(renderMustChangeBadge(false, LABELS))).toBe("无需改密");
  });

  it("角色徽章展示角色名，admin 用危险色", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(React.createElement(React.Fragment, null, renderRoleBadge("admin")));
    });
    const badge = container.querySelector("span");
    expect(badge?.textContent).toBe("admin");
    expect(badge?.className).toContain("text-destructive");
    act(() => root.unmount());
  });
});

describe("InfoCard / InfoField", () => {
  it("渲染 dt/dd 语义结构与标题", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(
        <InfoCard title="账户标识">
          <InfoField label="ID">u_1</InfoField>
        </InfoCard>,
      );
    });
    expect(container.textContent).toContain("账户标识");
    expect(container.querySelector("dt")?.textContent).toBe("ID");
    expect(container.querySelector("dd")?.textContent).toBe("u_1");
    expect(container.querySelector("dl")).not.toBeNull();
    act(() => root.unmount());
  });
});

describe("renderOauthTable", () => {
  it("无绑定时展示空态文案", () => {
    const text = renderText(renderOauthTable([], LABELS, () => ""));
    expect(text).toContain("暂无绑定");
  });

  it("多行绑定渲染提供方/账号/时间列", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(
        React.createElement(
          React.Fragment,
          null,
          renderOauthTable(
            [
              { providerId: "casdoor", accountId: "acc-1", createdAt: "2026-11-01T00:00:00Z" },
              { providerId: "github", accountId: "acc-2", createdAt: "2026-11-02T00:00:00Z" },
            ],
            LABELS,
            () => "2026-11-01",
          ),
        ),
      );
    });
    const rows = container.querySelectorAll("tbody tr");
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain("casdoor");
    expect(rows[0]?.textContent).toContain("2026-11-01");
    act(() => root.unmount());
  });
});
