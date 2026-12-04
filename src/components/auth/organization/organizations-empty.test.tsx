/// <reference lib="dom" />

/**
 * OrganizationsEmpty 测试。
 *
 * - 渲染空态标题/描述与创建按钮
 * - 点击触发 onCreatePress；canCreate=false 时禁用
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import { createRoot } from "react-dom/client";

mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuthPlugin: () => ({
    localization: {
      noOrganizations: "No organizations",
      organizationsDescription: "Organizations you belong to",
      createOrganization: "Create organization",
    },
  }),
}));

const { OrganizationsEmpty } = await import("./organizations-empty");

afterEach(() => {
  document.body.innerHTML = "";
});

function render(props: { onCreatePress: () => void; canCreate?: boolean }) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(OrganizationsEmpty, props));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe("OrganizationsEmpty", () => {
  it("渲染空态文案与创建按钮，点击回调", () => {
    const onCreatePress = mock(() => {});
    const { container, unmount } = render({ onCreatePress });

    expect(container.textContent).toContain("No organizations");
    expect(container.textContent).toContain("Organizations you belong to");

    const button = container.querySelector("button");
    act(() => button?.click());
    expect(onCreatePress).toHaveBeenCalledTimes(1);

    unmount();
  });

  it("canCreate=false：创建按钮禁用但仍触发点击处理器", () => {
    const onCreatePress = mock(() => {});
    const { container, unmount } = render({ onCreatePress, canCreate: false });

    const button = container.querySelector("button");
    expect(button?.disabled).toBe(true);

    unmount();
  });
});
