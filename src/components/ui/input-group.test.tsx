/// <reference lib="dom" />
import { describe, it, expect } from "bun:test";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
import React, { act } from "react";

import { createRoot } from "react-dom/client";

import {
  InputGroup,
  InputGroupInput,
  InputGroupButton,
  InputGroupAddon,
  InputGroupText,
  InputGroupTextarea,
} from "./input-group";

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

describe("InputGroup", () => {
  it("InputGroup + InputGroupInput + InputGroupButton 组合渲染", () => {
    const { container, unmount } = renderComponent(
      <InputGroup>
        <InputGroupInput placeholder="搜索" />
        <InputGroupButton>搜索</InputGroupButton>
      </InputGroup>,
    );
    const group = container.querySelector("[data-slot='input-group']");
    expect(group).not.toBeNull();
    expect(group!.getAttribute("role")).toBe("group");

    const input = container.querySelector("[data-slot='input-group-control']") as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(input.tagName).toBe("INPUT");
    expect(input.getAttribute("placeholder")).toBe("搜索");

    const button = container.querySelector("[data-slot='button']");
    expect(button).not.toBeNull();
    expect(button!.textContent).toContain("搜索");
    expect(button!.getAttribute("data-size")).toBe("xs");
    unmount();
  });

  it("InputGroupTextarea 渲染 textarea 控件", () => {
    const { container, unmount } = renderComponent(
      <InputGroup>
        <InputGroupTextarea placeholder="备注" />
      </InputGroup>,
    );
    const ta = container.querySelector("[data-slot='input-group-control']") as HTMLTextAreaElement;
    expect(ta).not.toBeNull();
    expect(ta.tagName).toBe("TEXTAREA");
    expect(ta.getAttribute("placeholder")).toBe("备注");
    unmount();
  });

  it("InputGroupAddon 渲染 data-align 与文本", () => {
    const { container, unmount } = renderComponent(
      <InputGroup>
        <InputGroupAddon align="inline-end">
          <InputGroupText>@</InputGroupText>
        </InputGroupAddon>
      </InputGroup>,
    );
    const addon = container.querySelector("[data-slot='input-group-addon']");
    expect(addon).not.toBeNull();
    expect(addon!.getAttribute("data-align")).toBe("inline-end");
    expect(addon!.textContent).toContain("@");
    unmount();
  });

  it("className 合并", () => {
    const { container, unmount } = renderComponent(<InputGroup className="my-group" />);
    const el = container.querySelector("[data-slot='input-group']")!;
    expect(el.className).toContain("my-group");
    expect(el.className).toContain("rounded-md");
    unmount();
  });
});
