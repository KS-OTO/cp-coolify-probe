/// <reference lib="dom" />
import { describe, it, expect } from "bun:test";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
import React, { act } from "react";

import { createRoot } from "react-dom/client";

import {
  Breadcrumb,
  BreadcrumbList,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbPage,
  BreadcrumbSeparator,
  BreadcrumbEllipsis,
} from "./breadcrumb";

function renderComponent(ui: React.ReactElement) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(ui);
  });
  return {
    container,
    unmount: () => {
      act(() => {
        root.unmount();
      });
      document.body.removeChild(container);
    },
  };
}

describe("Breadcrumb", () => {
  it("渲染 nav 并带 aria-label=breadcrumb", () => {
    const { container, unmount } = renderComponent(<Breadcrumb />);
    const nav = container.querySelector("[data-slot='breadcrumb']");
    expect(nav).not.toBeNull();
    expect(nav!.getAttribute("aria-label")).toBe("breadcrumb");
    unmount();
  });

  it("Item / Link / Page / Separator 组合渲染与分隔符", () => {
    const { container, unmount } = renderComponent(
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink href="/home">首页</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>当前页</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>,
    );
    expect(container.querySelector("[data-slot='breadcrumb-list']")).not.toBeNull();
    expect(container.querySelectorAll("[data-slot='breadcrumb-item']").length).toBe(2);
    const link = container.querySelector("[data-slot='breadcrumb-link']") as HTMLAnchorElement;
    expect(link).not.toBeNull();
    expect(link.getAttribute("href")).toBe("/home");
    expect(link.textContent).toContain("首页");
    const page = container.querySelector("[data-slot='breadcrumb-page']");
    expect(page?.textContent).toContain("当前页");
    expect(page?.getAttribute("aria-current")).toBe("page");
    // 默认分隔符渲染 chevron svg
    expect(container.querySelector("[data-slot='breadcrumb-separator'] svg")).not.toBeNull();
    unmount();
  });

  it("BreadcrumbLink asChild 渲染子元素", () => {
    const { container, unmount } = renderComponent(
      <BreadcrumbLink asChild>
        {/* 外部链接：规避 next/no-html-link-for-pages（内部导航应由 Link 承担） */}
        <a href="https://example.com/x">外部</a>
      </BreadcrumbLink>,
    );
    const el = container.querySelector("a[data-slot='breadcrumb-link']");
    expect(el).not.toBeNull();
    expect(el!.getAttribute("href")).toBe("https://example.com/x");
    unmount();
  });

  it("BreadcrumbEllipsis 渲染省略号", () => {
    const { container, unmount } = renderComponent(<BreadcrumbEllipsis />);
    expect(container.querySelector("[data-slot='breadcrumb-ellipsis']")).not.toBeNull();
    unmount();
  });
});
