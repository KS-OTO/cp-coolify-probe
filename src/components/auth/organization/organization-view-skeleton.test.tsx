/// <reference lib="dom" />

/**
 * OrganizationViewSkeleton 测试：hideSlug 控制副标题占位。
 */
import { afterEach, describe, expect, it } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

import { OrganizationViewSkeleton } from "./organization-view-skeleton";

afterEach(() => {
  document.body.innerHTML = "";
});

function render(props: { hideSlug?: boolean } = {}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(OrganizationViewSkeleton, props));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe("OrganizationViewSkeleton", () => {
  it("默认含 Logo 占位 + 名称/ slug 两行占位", () => {
    const { container, unmount } = render();
    // Logo 骨架 + 名称 + slug
    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBe(3);
    unmount();
  });

  it("hideSlug：只剩 Logo 与名称占位", () => {
    const { container, unmount } = render({ hideSlug: true });
    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBe(2);
    unmount();
  });
});
