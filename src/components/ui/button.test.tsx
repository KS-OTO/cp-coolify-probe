/// <reference lib="dom" />
import { describe, it, expect } from "bun:test";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
import React, { act } from "react";

import { createRoot } from "react-dom/client";

import { Button } from "./button";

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

describe("Button", () => {
  it("渲染默认 button，带 data-slot / data-variant / data-size 与文本", () => {
    const { container, unmount } = renderComponent(<Button>保存</Button>);
    const el = container.querySelector("[data-slot='button']");
    expect(el).not.toBeNull();
    expect(el!.tagName).toBe("BUTTON");
    expect(el!.getAttribute("data-variant")).toBe("default");
    expect(el!.getAttribute("data-size")).toBe("default");
    expect(el!.textContent).toContain("保存");
    expect(el!.className).toContain("bg-primary");
    unmount();
  });

  it("variant / size props 映射到 data 属性与 className", () => {
    const { container, unmount } = renderComponent(
      <Button variant="destructive" size="sm">
        Danger
      </Button>,
    );
    const el = container.querySelector("[data-slot='button']")!;
    expect(el.getAttribute("data-variant")).toBe("destructive");
    expect(el.getAttribute("data-size")).toBe("sm");
    expect(el.className).toContain("bg-destructive");
    expect(el.className).toContain("h-8");
    unmount();
  });

  it("className 与内置样式合并", () => {
    const { container, unmount } = renderComponent(<Button className="my-class">X</Button>);
    const el = container.querySelector("[data-slot='button']")!;
    expect(el.className).toContain("my-class");
    expect(el.className).toContain("inline-flex");
    unmount();
  });

  it("disabled 透传到原生 button", () => {
    const { container, unmount } = renderComponent(<Button disabled>禁用</Button>);
    const el = container.querySelector("[data-slot='button']") as HTMLButtonElement;
    expect(el.disabled).toBe(true);
    unmount();
  });

  it("asChild 时渲染为子元素并继承 data 属性", () => {
    const { container, unmount } = renderComponent(
      <Button asChild variant="outline">
        {/* 外部链接：规避 next/no-html-link-for-pages */}
        <a href="https://example.com/link">链接</a>
      </Button>,
    );
    const el = container.querySelector("a[data-slot='button']");
    expect(el).not.toBeNull();
    expect(el!.getAttribute("href")).toBe("https://example.com/link");
    expect(el!.getAttribute("data-variant")).toBe("outline");
    expect(el!.textContent).toContain("链接");
    unmount();
  });
});
