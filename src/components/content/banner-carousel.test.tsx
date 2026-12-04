/// <reference lib="dom" />

/**
 * 用户故事：
 * US-10（首页轮播）：作为访客访问首页时，web_home_top 运营位以轮播展示 Banner
 * （每 3s 自动切换，鼠标悬停暂停、移出恢复），点击幻灯片按跳转类型导向；
 * US-18（跳转四型）：url（当前页 / 新标签 + noopener）、internal（站内路径）、
 * announcement（公告详情）；非 https 的 url 值不跳转（深度防御）。
 * 空列表时不渲染轮播、不调度定时器（避免无意义定时任务）。
 */
import { describe, it, expect, mock, beforeEach, afterEach, jest } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

afterEach(() => {
  jest.useRealTimers();
  document.body.innerHTML = "";
});

const mockPush = mock(() => {});
const mockScrollNext = mock(() => {});
const mockOpen = mock(() => null);

/** embla 实例（shadcn Carousel 消费：canScroll 系列 + scroll 系列 + on/off） */
const emblaApi = {
  scrollNext: mockScrollNext,
  scrollPrev: mock(() => {}),
  canScrollPrev: () => true,
  canScrollNext: () => true,
  on: mock(() => {}),
  off: mock(() => {}),
};

mock.module("server-only", () => ({}));

mock.module("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
}));

mock.module("next-intlayer", () => ({
  useLocale: () => ({ locale: "zh-CN" }),
}));

mock.module("intlayer", () => ({
  getLocalizedUrl: (path: string, locale: string) => `/${locale}${path}`,
}));

// embla 手势引擎在 happy-dom 下无真实布局，mock 为固定 api
mock.module("embla-carousel-react", () => ({
  default: () => [() => {}, emblaApi],
}));

window.open = mockOpen as unknown as typeof window.open;

const { BannerCarousel } = await import("./banner-carousel");

function banner(overrides: Partial<Parameters<typeof BannerCarousel>[0]["banners"][number]>) {
  return {
    id: "b1",
    title: "双十一大促",
    imageUrl: "https://cdn.example.com/b1.jpg",
    mediaUrl: null,
    mediaType: null,
    linkType: "none" as const,
    linkValue: null,
    linkTarget: "_self" as const,
    ...overrides,
  };
}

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
      act(() => root.unmount());
      document.body.removeChild(container);
    },
  };
}

/** 触发 React 合成 onMouseEnter / onMouseLeave（经 mouseover/mouseout 委托） */
function hover(el: Element, type: "enter" | "leave") {
  act(() => {
    el.dispatchEvent(
      new MouseEvent(type === "enter" ? "mouseover" : "mouseout", {
        bubbles: true,
        relatedTarget: document.body,
      }),
    );
  });
}

function findSlide(container: ParentNode, label: string): HTMLButtonElement {
  const slide = Array.from(container.querySelectorAll("button")).find((b) => b.getAttribute("aria-label") === label);
  expect(slide).toBeTruthy();
  return slide as HTMLButtonElement;
}

beforeEach(() => {
  mockPush.mockClear();
  mockScrollNext.mockClear();
  mockOpen.mockClear();
});

describe("BannerCarousel（US-10 首页轮播 / US-18 跳转四型）", () => {
  it("空列表不渲染轮播", () => {
    const { container, unmount } = renderComponent(<BannerCarousel banners={[]} />);
    expect(container.querySelector("[data-slot='carousel']")).toBeNull();
    expect(container.textContent).toBe("");
    unmount();
  });

  it("渲染每条 Banner 为幻灯片，并带上下页控件", () => {
    const { container, unmount } = renderComponent(
      <BannerCarousel banners={[banner({}), banner({ id: "b2", title: "新品发布" })]} />,
    );

    expect(container.querySelector("[data-slot='carousel']")).not.toBeNull();
    expect(container.querySelectorAll("[data-slot='carousel-item']").length).toBe(2);
    expect(findSlide(container, "双十一大促")).toBeTruthy();
    expect(findSlide(container, "新品发布")).toBeTruthy();
    expect(container.querySelector("[data-slot='carousel-previous']")).not.toBeNull();
    expect(container.querySelector("[data-slot='carousel-next']")).not.toBeNull();
    unmount();
  });

  it("自动轮播：每 3s 切换一次，悬停暂停、移出恢复", () => {
    jest.useFakeTimers();
    const { container, unmount } = renderComponent(
      <BannerCarousel banners={[banner({}), banner({ id: "b2", title: "新品发布" })]} />,
    );
    const region = container.querySelector("[data-slot='carousel']") as HTMLElement;

    act(() => {
      jest.advanceTimersByTime(3000);
    });
    expect(mockScrollNext).toHaveBeenCalledTimes(1);

    // 悬停中断定时器
    hover(region, "enter");
    act(() => {
      jest.advanceTimersByTime(9000);
    });
    expect(mockScrollNext).toHaveBeenCalledTimes(1);

    // 移出恢复自动轮播
    hover(region, "leave");
    act(() => {
      jest.advanceTimersByTime(3000);
    });
    expect(mockScrollNext).toHaveBeenCalledTimes(2);

    // 卸载后定时器清理：不再触发切换
    unmount();
    act(() => {
      jest.advanceTimersByTime(9000);
    });
    expect(mockScrollNext).toHaveBeenCalledTimes(2);
  });

  it("announcement 型跳转本地化公告详情页", () => {
    const { container, unmount } = renderComponent(
      <BannerCarousel
        banners={[
          banner({ linkType: "announcement", linkValue: "ann-1" }),
          banner({ id: "b2", title: "空值幻灯片", linkType: "announcement", linkValue: null }),
        ]}
      />,
    );

    act(() => {
      findSlide(container, "双十一大促").click();
    });
    expect(mockPush).toHaveBeenCalledWith("/zh-CN/announcements/ann-1");

    // linkValue 缺省时不做无效跳转
    act(() => {
      findSlide(container, "空值幻灯片").click();
    });
    expect(mockPush).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("internal 型跳转本地化站内路径", () => {
    const { container, unmount } = renderComponent(
      <BannerCarousel banners={[banner({ linkType: "internal", linkValue: "/announcements" })]} />,
    );

    act(() => {
      findSlide(container, "双十一大促").click();
    });
    expect(mockPush).toHaveBeenCalledWith("/zh-CN/announcements");
    unmount();
  });

  it("url 型跳转：_blank 新标签打开（noopener,noreferrer）", () => {
    const { container, unmount } = renderComponent(
      <BannerCarousel
        banners={[
          banner({
            linkType: "url",
            linkValue: "https://example.com/promo",
            linkTarget: "_blank",
          }),
        ]}
      />,
    );

    act(() => {
      findSlide(container, "双十一大促").click();
    });
    expect(mockOpen).toHaveBeenCalledWith("https://example.com/promo", "_blank", "noopener,noreferrer");
    expect(mockPush).not.toHaveBeenCalled();
    unmount();
  });

  it("url 型跳转：_self 当前页跳转", () => {
    const { container, unmount } = renderComponent(
      <BannerCarousel banners={[{ ...banner({ linkType: "url", linkValue: "https://example.com/promo" }) }]} />,
    );

    act(() => {
      findSlide(container, "双十一大促").click();
    });
    expect(window.location.href).toBe("https://example.com/promo");
    expect(mockOpen).not.toHaveBeenCalled();
    unmount();
  });

  it("url 型非 https 值不跳转（客户端兜底校验）", () => {
    const { container, unmount } = renderComponent(
      <BannerCarousel
        banners={[
          banner({ linkType: "url", linkValue: "http://insecure.example.com" }),
          banner({ id: "b2", title: "空值幻灯片", linkType: "url", linkValue: null }),
        ]}
      />,
    );

    act(() => {
      findSlide(container, "双十一大促").click();
    });
    act(() => {
      findSlide(container, "空值幻灯片").click();
    });
    expect(mockOpen).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
    unmount();
  });

  it("linkType=none 点击无跳转", () => {
    const { container, unmount } = renderComponent(<BannerCarousel banners={[banner({ linkType: "none" })]} />);

    act(() => {
      findSlide(container, "双十一大促").click();
    });
    expect(mockOpen).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
    unmount();
  });
});
