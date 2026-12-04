/// <reference lib="dom" />

/**
 * OrganizationSettings 测试：简介卡片 + 插件 organizationCards + 危险区。
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import { createRoot } from "react-dom/client";

const extraCard = mock<(props: { organizationId: string; organizationSlug: string }) => null>(() => null);

const ExtraCard = (props: { organizationId: string; organizationSlug: string }) => {
  extraCard(props);
  return React.createElement("div", { "data-testid": "extra-card" });
};

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({
    authClient: {},
    plugins: [{ id: "api-key", organizationCards: [ExtraCard] }, { id: "no-cards" }],
  }),
}));

mock.module("./organization-profile", () => ({
  OrganizationProfile: () => React.createElement("div", { "data-testid": "profile" }),
}));

mock.module("../api-key/organization-api-keys", () => ({
  OrganizationApiKeys: () => React.createElement("div", { "data-testid": "api-keys" }),
}));

mock.module("./organization-danger-zone", () => ({
  OrganizationDangerZone: () => React.createElement("div", { "data-testid": "danger" }),
}));

const { OrganizationSettings } = await import("./organization-settings");

afterEach(() => {
  document.body.innerHTML = "";
  extraCard.mockClear();
});

function render() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      React.createElement(OrganizationSettings, {
        organizationId: "org-1",
        organizationSlug: "acme",
      }),
    );
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe("OrganizationSettings", () => {
  it("按顺序渲染简介、插件卡片与危险区", () => {
    const { container, unmount } = render();

    const order = Array.from(container.children[0]?.children ?? []).map((child) => child.getAttribute("data-testid"));
    expect(order).toEqual(["profile", "extra-card", "api-keys", "danger"]);

    unmount();
  });

  it("organizationCards 接收 organizationId/organizationSlug", () => {
    const { unmount } = render();

    expect(extraCard).toHaveBeenCalledWith({
      organizationId: "org-1",
      organizationSlug: "acme",
    });

    unmount();
  });

  it("透传 className 与容器属性", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    act(() => {
      root.render(
        React.createElement(OrganizationSettings, {
          className: "custom-class",
          "data-testid": "settings",
          organizationId: "org-1",
          organizationSlug: "acme",
        }),
      );
    });

    expect(container.querySelector('[data-testid="settings"]')?.className).toContain("custom-class");

    act(() => root.unmount());
  });
});
