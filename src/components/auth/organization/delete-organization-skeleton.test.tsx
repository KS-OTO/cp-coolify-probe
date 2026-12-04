/// <reference lib="dom" />

import { afterEach, describe, expect, it } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

import { DeleteOrganizationSkeleton } from "./delete-organization-skeleton";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("DeleteOrganizationSkeleton", () => {
  it("渲染与删除行一致的骨架占位", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    act(() => {
      root.render(React.createElement(DeleteOrganizationSkeleton));
    });

    // 标题 + 描述 + 操作按钮三处占位
    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBe(3);
    expect(container.querySelector("button")).toBeNull();

    act(() => root.unmount());
  });
});
