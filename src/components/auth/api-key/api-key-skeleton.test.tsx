/// <reference lib="dom" />
import { afterEach, describe, expect, it } from "bun:test";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
import React, { act } from "react";

import { createRoot } from "react-dom/client";

import { ApiKeySkeleton } from "./api-key-skeleton";
afterEach(() => {
  document.body.innerHTML = "";
});
describe("ApiKeySkeleton", () => {
  it("渲染骨架占位", () => {
    const c = document.createElement("div");
    document.body.appendChild(c);
    const root = createRoot(c);
    act(() => {
      root.render(<ApiKeySkeleton />);
    });
    expect(c.childElementCount).toBeGreaterThan(0);
    act(() => {
      root.unmount();
    });
  });
});
