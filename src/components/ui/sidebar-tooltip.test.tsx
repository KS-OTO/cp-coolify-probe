/// <reference lib="dom" />

import { describe, it, expect } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  /* 已注册 */
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

import { SidebarMenuButton, SidebarProvider } from "@/components/ui/sidebar";

describe("sidebar tooltip spread", () => {
  it("string tooltip 正常", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(
        React.createElement(
          SidebarProvider,
          null,
          React.createElement(SidebarMenuButton, { tooltip: "工作台" }, "工作台"),
        ),
      );
    });
    expect(container.textContent).toContain("工作台");
    act(() => root.unmount());
  });

  it("String 对象 tooltip（intlayer 值形态）不产生 $$typeof 泄漏", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const warnings: string[] = [];
    const orig = console.error;
    console.error = (...args: unknown[]) => {
      warnings.push(String(args[0]));
    };
    act(() => {
      root.render(
        React.createElement(
          SidebarProvider,
          null,
          React.createElement(
            SidebarMenuButton,
            { tooltip: Object.assign(new String("工作台"), { value: "工作台" }) },
            "工作台",
          ),
        ),
      );
    });
    console.error = orig;
    const leaked = warnings.filter((w) => w.includes("$$typeof") || w.includes("Invalid"));
    expect(leaked).toEqual([]);
    act(() => root.unmount());
  });

  it("React 元素 tooltip 产生 $$typeof 泄漏（复现日志警告）", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const warnings: string[] = [];
    const orig = console.error;
    console.error = (...args: unknown[]) => {
      warnings.push(String(args[0]));
    };
    act(() => {
      root.render(
        React.createElement(
          SidebarProvider,
          null,
          React.createElement(SidebarMenuButton, { tooltip: React.createElement("span", null, "工作台") }, "工作台"),
        ),
      );
    });
    console.error = orig;
    const leaked = warnings.filter((w) => w.includes("$$typeof") || w.includes("Invalid attribute"));
    expect(leaked).toHaveLength(0); // 期望为 0：若此处泄漏则证明根源在此
    act(() => root.unmount());
  });
});
