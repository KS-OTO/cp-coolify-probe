/// <reference lib="dom" />

/**
 * Item 组件族契约测试。
 *
 * 用户故事：作为用户，我在设置页/列表页看到成组的条目（ItemGroup）时，希望条目支持
 * media/title/description/actions/header/footer 等区块布局、variant/size 视觉变体，
 * 以及 asChild 语义化渲染（把交互元素作为根节点），同时外部 className 与内置样式正确合并。
 *
 * 契约：
 * - Item 默认渲染 div[data-slot='item']，data-variant/data-size 正确，children 渲染
 * - variant/size 变体生效（outline → border-border，sm → px-4 py-3）
 * - asChild 将根节点替换为子元素并保留 data-slot / 样式 / 额外 props
 * - ItemGroup 渲染 role='list'；ItemMedia/ItemContent/ItemTitle/ItemDescription/ItemActions/
 *   ItemHeader/ItemFooter 渲染对应 data-slot、children 与 className 合并
 * - ItemSeparator 渲染水平分隔线（data-slot='item-separator'，orientation=horizontal）
 */
import { describe, expect, it } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemFooter,
  ItemGroup,
  ItemHeader,
  ItemMedia,
  ItemSeparator,
  ItemTitle,
} from "./item";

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

describe("Item 组件族", () => {
  it("Item 默认渲染 div[data-slot='item'] 并带 data-variant/data-size", () => {
    const { container, unmount } = renderComponent(<Item>内容</Item>);
    const el = container.querySelector("[data-slot='item']")!;
    expect(el.tagName).toBe("DIV");
    expect(el.getAttribute("data-variant")).toBe("default");
    expect(el.getAttribute("data-size")).toBe("default");
    expect(el.className).toContain("group/item");
    expect(el.className).toContain("gap-4 p-4");
    expect(el.textContent).toBe("内容");
    unmount();
  });

  it("variant/size 变体生效", () => {
    const { container, unmount } = renderComponent(
      <Item variant="outline" size="sm">
        x
      </Item>,
    );
    const el = container.querySelector("[data-slot='item']")!;
    expect(el.getAttribute("data-variant")).toBe("outline");
    expect(el.getAttribute("data-size")).toBe("sm");
    expect(el.className).toContain("border-border");
    expect(el.className).toContain("px-4 py-3");
    unmount();
  });

  it("className 与内置样式合并，children 渲染，额外 props 透传", () => {
    const { container, unmount } = renderComponent(
      <Item className="my-item" data-testid="my-item">
        <span>child</span>
      </Item>,
    );
    const el = container.querySelector("[data-slot='item']")!;
    expect(el.className).toContain("my-item");
    expect(el.getAttribute("data-testid")).toBe("my-item");
    expect(el.querySelector("span")?.textContent).toBe("child");
    unmount();
  });

  it("asChild 用子元素作为根节点并保留 data-slot / 样式 / props", () => {
    const { container, unmount } = renderComponent(
      <Item asChild className="item-link" data-testid="as-child">
        <a href="https://example.com/settings">设置</a>
      </Item>,
    );
    const el = container.querySelector("[data-slot='item']")!;
    expect(el.tagName).toBe("A");
    expect(el.getAttribute("href")).toBe("https://example.com/settings");
    expect(el.className).toContain("item-link");
    expect(el.className).toContain("group/item");
    expect(el.getAttribute("data-testid")).toBe("as-child");
    expect(el.textContent).toBe("设置");
    unmount();
  });

  it("ItemMedia 渲染 data-slot 与 variant 变体", () => {
    const { container, unmount } = renderComponent(<ItemMedia variant="icon" className="my-media" />);
    const el = container.querySelector("[data-slot='item-media']")!;
    expect(el.getAttribute("data-variant")).toBe("icon");
    expect(el.className).toContain("my-media");
    expect(el.className).toContain("size-8");
    unmount();
  });

  it("ItemGroup 渲染 role='list' 与 data-slot='item-group'，子条目数量正确", () => {
    const { container, unmount } = renderComponent(
      <ItemGroup className="my-group">
        <Item>a</Item>
        <Item>b</Item>
      </ItemGroup>,
    );
    const group = container.querySelector("[data-slot='item-group']")!;
    expect(group.getAttribute("role")).toBe("list");
    expect(group.className).toContain("my-group");
    expect(container.querySelectorAll("[data-slot='item']").length).toBe(2);
    unmount();
  });

  it("ItemContent/Title/Description/Actions/Header/Footer 渲染对应 data-slot 与 children", () => {
    const { container, unmount } = renderComponent(
      <Item>
        <ItemHeader className="my-header">
          <ItemContent>
            <ItemTitle>标题</ItemTitle>
            <ItemDescription>描述</ItemDescription>
          </ItemContent>
          <ItemActions>
            <button>操作</button>
          </ItemActions>
        </ItemHeader>
        <ItemFooter>底部</ItemFooter>
      </Item>,
    );
    expect(container.querySelector("[data-slot='item-header']")?.className).toContain("my-header");
    expect(container.querySelector("[data-slot='item-content']")).not.toBeNull();
    const title = container.querySelector("[data-slot='item-title']")!;
    expect(title.textContent).toBe("标题");
    const desc = container.querySelector("[data-slot='item-description']")!;
    expect(desc.tagName).toBe("P");
    expect(desc.textContent).toBe("描述");
    const actions = container.querySelector("[data-slot='item-actions']")!;
    expect(actions.querySelector("button")?.textContent).toBe("操作");
    expect(container.querySelector("[data-slot='item-footer']")?.textContent).toBe("底部");
    unmount();
  });

  it("ItemSeparator 渲染水平分隔线", () => {
    const { container, unmount } = renderComponent(
      <ItemGroup>
        <Item>a</Item>
        <ItemSeparator />
        <Item>b</Item>
      </ItemGroup>,
    );
    const sep = container.querySelector("[data-slot='item-separator']")!;
    expect(sep).not.toBeNull();
    expect(sep.getAttribute("data-orientation")).toBe("horizontal");
    unmount();
  });
});
