/// <reference lib="dom" />

/**
 * OrganizationLogo 测试。
 *
 * - isPending 且无 organization：骨架占位
 * - 有 logo：AvatarImage 指向该地址
 * - 无 logo / 空白 logo：回退为名称前两字符大写，或自定义 fallback，或默认图标
 * - size 映射到容器尺寸类
 *
 * Avatar 基元用轻量 stub 替代：radix Avatar 仅在图片加载后挂载 <img>，
 * happy-dom 不会触发 load，无法观察 src 传递。
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

mock.module("@/components/ui/avatar", () => ({
  Avatar: ({ children, ...rest }: { children?: React.ReactNode; className?: string }) =>
    React.createElement("div", { "data-slot": "avatar", ...rest }, children),
  AvatarImage: ({ src, alt }: { src?: string; alt?: string }) =>
    React.createElement("img", { "data-slot": "avatar-image", src, alt }),
  AvatarFallback: ({ children }: { children?: React.ReactNode }) =>
    React.createElement("span", { "data-slot": "avatar-fallback" }, children),
}));

const { OrganizationLogo } = await import("./organization-logo");
type OrganizationLogoProps = React.ComponentProps<typeof OrganizationLogo>;

afterEach(() => {
  document.body.innerHTML = "";
});

function render(props: OrganizationLogoProps = {}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(OrganizationLogo, props));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe("OrganizationLogo", () => {
  it("isPending 且无 organization：渲染骨架", () => {
    const { container, unmount } = render({ isPending: true });
    expect(container.querySelector('[data-slot="skeleton"]')).not.toBeNull();
    expect(container.querySelector('[data-slot="avatar"]')).toBeNull();
    unmount();
  });

  it("isPending 但有 organization：正常渲染头像（骨架仅用于未知数据）", () => {
    const { container, unmount } = render({
      isPending: true,
      organization: { name: "Acme" },
    });
    expect(container.querySelector('[data-slot="avatar"]')).not.toBeNull();
    unmount();
  });

  it("有 logo：AvatarImage.src 指向该地址", () => {
    const { container, unmount } = render({
      organization: { name: "Acme", logo: "https://cdn.example.com/acme.png" },
    });

    const image = container.querySelector('[data-slot="avatar-image"]');
    expect(image?.getAttribute("src")).toBe("https://cdn.example.com/acme.png");
    expect(image?.getAttribute("alt")).toBe("Acme");

    unmount();
  });

  it("无 logo：回退为名称前两字符大写", () => {
    const { container, unmount } = render({ organization: { name: "acme corp" } });
    expect(container.querySelector('[data-slot="avatar-fallback"]')?.textContent).toBe("AC");
    unmount();
  });

  it("空白 logo 视为未设置", () => {
    const { container, unmount } = render({
      organization: { name: "Acme", logo: "   " },
    });
    expect(container.querySelector('[data-slot="avatar-image"]')?.getAttribute("src")).toBeNull();
    expect(container.querySelector('[data-slot="avatar-fallback"]')?.textContent).toBe("AC");
    unmount();
  });

  it("无 organization：回退为默认图标", () => {
    const { container, unmount } = render();
    expect(container.querySelector('[data-slot="avatar-fallback"] svg')).not.toBeNull();
    unmount();
  });

  it("自定义 fallback 优先于名称缩写", () => {
    const { container, unmount } = render({
      organization: { name: "Acme" },
      fallback: "★",
    });
    expect(container.querySelector('[data-slot="avatar-fallback"]')?.textContent).toBe("★");
    unmount();
  });

  it("size 映射到尺寸类", () => {
    const small = render({ size: "sm" });
    expect(small.container.querySelector('[data-slot="avatar"]')?.className).toContain("size-8");
    small.unmount();

    const medium = render({ size: "md" });
    expect(medium.container.querySelector('[data-slot="avatar"]')?.className).toContain("size-10");
    medium.unmount();

    const large = render({ size: "lg" });
    expect(large.container.querySelector('[data-slot="avatar"]')?.className).toContain("size-12");
    large.unmount();
  });
});
