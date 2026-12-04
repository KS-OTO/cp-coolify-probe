/// <reference lib="dom" />

import { afterEach, describe, expect, it } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

import { UserInvitationRowSkeleton } from "./user-invitation-row-skeleton";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("UserInvitationRowSkeleton", () => {
  it("渲染头像与两行文案占位", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    act(() => {
      root.render(React.createElement(UserInvitationRowSkeleton));
    });

    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBe(3);

    act(() => root.unmount());
  });
});
