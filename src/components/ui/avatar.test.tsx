/// <reference lib="dom" />
import { describe, it, expect } from "bun:test";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
import React, { act } from "react";

import { createRoot } from "react-dom/client";

import { Avatar, AvatarImage, AvatarFallback, AvatarBadge, AvatarGroup, AvatarGroupCount } from "./avatar";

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

describe("Avatar", () => {
  it("渲染 avatar 根元素与 data-size", () => {
    const { container, unmount } = renderComponent(<Avatar size="lg" />);
    const el = container.querySelector("[data-slot='avatar']");
    expect(el).not.toBeNull();
    expect(el!.getAttribute("data-size")).toBe("lg");
    unmount();
  });

  it("AvatarImage 渲染 img 并透传 src / alt（图片加载完成后）", () => {
    // radix 通过 window.Image 创建探测图片，覆盖构造器需经 window 访问
    const ImageWindow = window as unknown as { Image: typeof window.Image };
    const RealImage = window.Image;
    class LoadedImage {
      complete = true;
      naturalWidth = 100;
      crossOrigin: string | null = null;
      referrerPolicy = "";
      addEventListener() {}
      removeEventListener() {}
      set src(_v: string) {}
      get src() {
        return "";
      }
    }
    ImageWindow.Image = LoadedImage;
    try {
      const { container, unmount } = renderComponent(
        <Avatar>
          <AvatarImage src="https://example.com/a.png" alt="用户头像" />
        </Avatar>,
      );
      const img = container.querySelector("[data-slot='avatar-image']") as HTMLImageElement | null;
      expect(img).not.toBeNull();
      expect(img!.getAttribute("src")).toBe("https://example.com/a.png");
      expect(img!.getAttribute("alt")).toBe("用户头像");
      unmount();
    } finally {
      ImageWindow.Image = RealImage;
    }
  });

  it("AvatarFallback 无图时渲染回退文本", () => {
    const { container, unmount } = renderComponent(
      <Avatar>
        <AvatarFallback>AB</AvatarFallback>
      </Avatar>,
    );
    const fb = container.querySelector("[data-slot='avatar-fallback']");
    expect(fb).not.toBeNull();
    expect(fb!.textContent).toContain("AB");
    unmount();
  });

  it("AvatarBadge 渲染 data-slot", () => {
    const { container, unmount } = renderComponent(
      <Avatar>
        <AvatarFallback>AB</AvatarFallback>
        <AvatarBadge />
      </Avatar>,
    );
    expect(container.querySelector("[data-slot='avatar-badge']")).not.toBeNull();
    unmount();
  });

  it("AvatarGroup 组合多个头像并合并自定义 className", () => {
    const { container, unmount } = renderComponent(
      <AvatarGroup className="custom-group">
        <Avatar>
          <AvatarFallback>AB</AvatarFallback>
        </Avatar>
        <Avatar>
          <AvatarFallback>CD</AvatarFallback>
        </Avatar>
      </AvatarGroup>,
    );
    const group = container.querySelector("[data-slot='avatar-group']");
    expect(group).not.toBeNull();
    expect(group!.className).toContain("custom-group");
    expect(container.querySelectorAll("[data-slot='avatar']").length).toBe(2);
    unmount();
  });

  it("AvatarGroupCount 渲染剩余数量文本", () => {
    const { container, unmount } = renderComponent(
      <AvatarGroup>
        <Avatar>
          <AvatarFallback>AB</AvatarFallback>
        </Avatar>
        <AvatarGroupCount className="custom-count">+3</AvatarGroupCount>
      </AvatarGroup>,
    );
    const count = container.querySelector("[data-slot='avatar-group-count']");
    expect(count).not.toBeNull();
    expect(count!.textContent).toBe("+3");
    expect(count!.className).toContain("custom-count");
    unmount();
  });
});
