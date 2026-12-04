/// <reference lib="dom" />

/**
 * 用户故事：US-10/19（Banner 多形态媒体与降级）。
 */
import { describe, it, expect, beforeEach } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}
import React from "react";

import { createRoot } from "react-dom/client";
// eslint-disable-next-line no-restricted-imports -- SSR 快照断言需要服务端渲染
import { renderToStaticMarkup } from "react-dom/server";

import { BannerImage } from "./banner-image";

function render(ui: React.ReactElement): { container: HTMLElement; unmount: () => void } {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  React.act(() => {
    root.render(ui);
  });
  return {
    container,
    unmount: () => {
      React.act(() => {
        root.unmount();
      });
      container.remove();
    },
  };
}

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("BannerImage（媒体渲染与降级）", () => {
  it("无动态媒体时渲染静态图（US-10）", () => {
    const { container, unmount } = render(<BannerImage imageUrl="https://cdn.example.com/a.png" alt="图" />);
    const img = container.querySelector("img");
    expect(img?.getAttribute("src")).toBe("https://cdn.example.com/a.png");
    unmount();
  });

  it("静态图加载失败降级占位（IMG-008）", () => {
    const { container, unmount } = render(<BannerImage imageUrl="https://cdn.example.com/broken.png" alt="图" />);
    const img = container.querySelector("img");
    React.act(() => {
      img?.dispatchEvent(new Event("error"));
    });
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("svg")).not.toBeNull();
    unmount();
  });

  it("视频形态挂载后渲染 video 元素（poster + preload=none）", () => {
    const { container, unmount } = render(
      <BannerImage
        imageUrl="https://cdn.example.com/poster.png"
        mediaUrl="https://cdn.example.com/a.mp4"
        mediaType="video"
        alt="视频"
      />,
    );
    const video = container.querySelector("video");
    expect(video).not.toBeNull();
    expect(video?.getAttribute("src")).toBe("https://cdn.example.com/a.mp4");
    expect(video?.getAttribute("poster")).toBe("https://cdn.example.com/poster.png");
    expect(video?.getAttribute("preload")).toBe("none");

    unmount();
  });

  it("视频加载失败降级回静态图", () => {
    const { container, unmount } = render(
      <BannerImage
        imageUrl="https://cdn.example.com/poster.png"
        mediaUrl="https://cdn.example.com/broken.mp4"
        mediaType="video"
        alt="视频"
      />,
    );
    const video = container.querySelector("video");
    expect(video).not.toBeNull();
    React.act(() => {
      video?.dispatchEvent(new Event("error"));
    });
    expect(container.querySelector("video")).toBeNull();
    const img = container.querySelector("img");
    expect(img?.getAttribute("src")).toBe("https://cdn.example.com/poster.png");

    unmount();
  });

  it("SSR 快照恒为静态图（与客户端首帧一致，规避 hydration mismatch）", () => {
    const html = renderToStaticMarkup(
      <BannerImage
        imageUrl="https://cdn.example.com/a.png"
        mediaUrl="https://cdn.example.com/a.mp4"
        mediaType="video"
        alt="图"
      />,
    );
    expect(html).toContain("<img");
    expect(html).not.toContain("<video");
  });
});
