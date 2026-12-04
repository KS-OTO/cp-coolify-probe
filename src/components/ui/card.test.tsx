/// <reference lib="dom" />
import { describe, it, expect } from "bun:test";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
import React, { act } from "react";

import { createRoot } from "react-dom/client";

import { Card, CardHeader, CardTitle, CardDescription, CardAction, CardContent, CardFooter } from "./card";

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

describe("Card 系列", () => {
  it("Card 渲染 data-slot 与 children", () => {
    const { container, unmount } = renderComponent(<Card>内容</Card>);
    const el = container.querySelector("[data-slot='card']");
    expect(el).not.toBeNull();
    expect(el!.textContent).toContain("内容");
    expect(el!.className).toContain("rounded-xl");
    unmount();
  });

  it("CardHeader / CardTitle / CardDescription / CardContent / CardFooter 组合渲染", () => {
    const { container, unmount } = renderComponent(
      <Card>
        <CardHeader>
          <CardTitle>标题</CardTitle>
          <CardDescription>描述</CardDescription>
        </CardHeader>
        <CardContent>正文</CardContent>
        <CardFooter>底部</CardFooter>
      </Card>,
    );
    expect(container.querySelector("[data-slot='card-header']")).not.toBeNull();
    const title = container.querySelector("[data-slot='card-title']");
    expect(title?.textContent).toContain("标题");
    const desc = container.querySelector("[data-slot='card-description']");
    expect(desc?.textContent).toContain("描述");
    const content = container.querySelector("[data-slot='card-content']");
    expect(content?.textContent).toContain("正文");
    const footer = container.querySelector("[data-slot='card-footer']");
    expect(footer?.textContent).toContain("底部");
    unmount();
  });

  it("CardAction 渲染 data-slot", () => {
    const { container, unmount } = renderComponent(
      <Card>
        <CardHeader>
          <CardTitle>t</CardTitle>
          <CardAction>action</CardAction>
        </CardHeader>
      </Card>,
    );
    const el = container.querySelector("[data-slot='card-action']");
    expect(el).not.toBeNull();
    expect(el!.textContent).toContain("action");
    unmount();
  });

  it("className 合并到各元素", () => {
    const { container, unmount } = renderComponent(
      <Card className="c-card">
        <CardContent className="c-content">x</CardContent>
      </Card>,
    );
    expect(container.querySelector("[data-slot='card']")!.className).toContain("c-card");
    expect(container.querySelector("[data-slot='card-content']")!.className).toContain("c-content");
    unmount();
  });
});
