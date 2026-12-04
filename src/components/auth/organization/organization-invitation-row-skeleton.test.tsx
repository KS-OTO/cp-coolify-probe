/// <reference lib="dom" />

/**
 * OrganizationInvitationRowSkeleton 测试：表格行占位。
 */
import { afterEach, describe, expect, it } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

import { OrganizationInvitationRowSkeleton } from "./organization-invitation-row-skeleton";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("OrganizationInvitationRowSkeleton", () => {
  it("渲染单元格占位骨架", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    act(() => {
      root.render(React.createElement(OrganizationInvitationRowSkeleton));
    });

    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBe(4);

    act(() => root.unmount());
  });
});
