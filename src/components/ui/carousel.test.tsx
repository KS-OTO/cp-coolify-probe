/// <reference lib="dom" />
/**
 * Carousel（shadcn 官方组件 + embla）行为测试。
 *
 * 用户故事：作为落地页访客，我希望轮播图能按 embla 的真实状态呈现——
 * 首帧两侧按钮不可点（无可翻页内容），滑动后按实际可滚动方向启用；
 * 方向键与按钮都能翻页，且水平/垂直两种朝向的布局与定位都正确。
 * 同时：`useCarouselApi` 让子树内组件拿到 embla 实例；脱离 `<Carousel>` 使用子组件时立即报错，
 * 避免静默渲染出坏布局。
 *
 * 说明：`embla-carousel-react` 被替换为可控桩（mock.module 先于被测模块加载，
 * 故此处用动态 import），桩记录 `on` 注册的回调，测试内手动触发 select/reInit，
 * 并按 embla 真实契约把 api 作为回调入参传入。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
globalThis.matchMedia ??= (q: string) =>
  ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
    media: q,
    onchange: null,
  }) as MediaQueryList;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

// —— embla 桩状态（模块级：mock.module 工厂与用例共享）——
// 可滚动态：由各用例直接改写，模拟 embla 滑动后的状态
let emblaPrevScrollable = false;
let emblaNextScrollable = false;
// 事件回调登记表：Carousel 经 api.on 注册，测试内手动触发
const emblaHandlers: Record<string, Array<(api: EmblaStubApi) => void>> = {};

type EmblaStubApi = {
  canScrollPrev: () => boolean;
  canScrollNext: () => boolean;
  scrollPrev: () => void;
  scrollNext: () => void;
  on: (event: string, callback: (api: EmblaStubApi) => void) => void;
  off: (event: string, callback: (api: EmblaStubApi) => void) => void;
  rootNode: () => HTMLElement;
  scrollSnapList: () => number[];
};

const emblaApi: EmblaStubApi = {
  canScrollPrev: mock(() => emblaPrevScrollable),
  canScrollNext: mock(() => emblaNextScrollable),
  scrollPrev: mock(() => {}),
  scrollNext: mock(() => {}),
  on: mock((event: string, callback: (api: EmblaStubApi) => void) => {
    (emblaHandlers[event] ??= []).push(callback);
  }),
  off: mock((event: string, callback: (api: EmblaStubApi) => void) => {
    emblaHandlers[event] = (emblaHandlers[event] ?? []).filter((item) => item !== callback);
  }),
  rootNode: mock(() => document.createElement("div")),
  scrollSnapList: mock(() => [0, 1]),
};

// useEmblaCarousel 的入参记录，以及被 CarouselContent 消费的 viewport ref 落点
const emblaHookCalls: Array<[unknown, unknown]> = [];
let emblaViewportNode: HTMLElement | null = null;
const emblaViewportRef = (node: HTMLElement | null) => {
  emblaViewportNode = node;
};

const mockUseEmblaCarousel = mock((options?: unknown, plugins?: unknown) => {
  emblaHookCalls.push([options, plugins]);
  return [emblaViewportRef, emblaApi];
});

mock.module("embla-carousel-react", () => ({ default: mockUseEmblaCarousel }));

// 动态导入（非静态 import）：mock.module 必须在被测模块加载前注册
const { Carousel, CarouselContent, CarouselItem, CarouselPrevious, CarouselNext, useCarouselApi } =
  await import("./carousel");

type CarouselProps = React.ComponentProps<typeof Carousel>;

/** 触发 Carousel 注册到 embla 的事件回调（按 embla 契约回传 api） */
function fireEmblaEvent(event: string): void {
  const handlers = emblaHandlers[event] ?? [];
  expect(handlers.length).toBeGreaterThan(0);
  for (const handler of handlers) handler(emblaApi);
}

beforeEach(() => {
  emblaPrevScrollable = false;
  emblaNextScrollable = false;
  emblaViewportNode = null;
  emblaHookCalls.length = 0;
  for (const key of Object.keys(emblaHandlers)) delete emblaHandlers[key];
  mockUseEmblaCarousel.mockClear();
  for (const fn of [
    emblaApi.canScrollPrev,
    emblaApi.canScrollNext,
    emblaApi.scrollPrev,
    emblaApi.scrollNext,
    emblaApi.on,
    emblaApi.off,
  ]) {
    fn.mockClear();
  }
});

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
      container.remove();
    },
  };
}

/** 标准轮播树：内容 + 两个方向按钮 */
function carouselTree(props: CarouselProps = {}) {
  return (
    <Carousel {...props}>
      <CarouselContent>
        <CarouselItem>幻灯片一</CarouselItem>
      </CarouselContent>
      <CarouselPrevious />
      <CarouselNext />
    </Carousel>
  );
}

function queryButton(container: HTMLElement, slot: string): HTMLButtonElement {
  const node = container.querySelector(`[data-slot='${slot}']`);
  expect(node).not.toBeNull();
  return node as HTMLButtonElement;
}

describe("Carousel（轮播组件）", () => {
  it("水平方向渲染轮播区域、内容、滑块与方向按钮", () => {
    const { container, unmount } = renderComponent(carouselTree());

    const region = container.querySelector("[data-slot='carousel']");
    expect(region?.getAttribute("role")).toBe("region");
    expect(region?.getAttribute("aria-roledescription")).toBe("carousel");

    const content = container.querySelector("[data-slot='carousel-content']");
    expect(content?.className).toContain("overflow-hidden");
    // embla 的 viewport ref 落在 content 根节点上
    expect(emblaViewportNode).toBe(content);
    const track = content?.firstElementChild as HTMLElement;
    expect(track.className).toContain("flex");
    expect(track.className).toContain("-ml-4");

    const item = container.querySelector("[data-slot='carousel-item']");
    expect(item?.getAttribute("role")).toBe("group");
    expect(item?.getAttribute("aria-roledescription")).toBe("slide");
    expect(item?.className).toContain("basis-full");
    expect(item?.className).toContain("pl-4");
    expect(item?.textContent).toBe("幻灯片一");

    const prev = queryButton(container, "carousel-previous");
    const next = queryButton(container, "carousel-next");
    expect(prev.className).toContain("-left-12");
    expect(prev.textContent).toContain("Previous slide");
    expect(next.className).toContain("-right-12");
    expect(next.textContent).toContain("Next slide");
    // 未收到 embla 状态同步前的按钮不可用
    expect(prev.disabled).toBe(true);
    expect(next.disabled).toBe(true);

    unmount();
  });

  it("useCarouselApi 在子树内暴露 embla api", () => {
    const onApi = mock((_api: unknown) => {});
    function ApiProbe() {
      const api = useCarouselApi();
      React.useEffect(() => {
        onApi(api);
      }, [api]);
      return null;
    }
    const { unmount } = renderComponent(
      <Carousel>
        <CarouselContent>
          <CarouselItem>幻灯片一</CarouselItem>
        </CarouselContent>
        <ApiProbe />
      </Carousel>,
    );

    expect(onApi).toHaveBeenCalledTimes(1);
    expect(onApi.mock.calls[0]?.[0]).toBe(emblaApi);

    unmount();
  });

  it("embla select/reInit 事件同步按钮可用状态，卸载时注销回调", () => {
    const { container, unmount } = renderComponent(carouselTree());
    const prev = queryButton(container, "carousel-previous");
    const next = queryButton(container, "carousel-next");

    expect(emblaApi.on).toHaveBeenCalledWith("select", expect.any(Function));
    expect(emblaApi.on).toHaveBeenCalledWith("reInit", expect.any(Function));
    expect(prev.disabled).toBe(true);
    expect(next.disabled).toBe(true);

    // 外部滑到末尾：两侧都可滚动
    emblaPrevScrollable = true;
    emblaNextScrollable = true;
    act(() => fireEmblaEvent("select"));
    expect(prev.disabled).toBe(false);
    expect(next.disabled).toBe(false);

    // reInit 同样触发同步：回到起点，仅右侧可滚动
    emblaPrevScrollable = false;
    act(() => fireEmblaEvent("reInit"));
    expect(prev.disabled).toBe(true);
    expect(next.disabled).toBe(false);

    unmount();
    expect(emblaApi.off).toHaveBeenCalledWith("select", expect.any(Function));
    expect(emblaApi.off).toHaveBeenCalledWith("reInit", expect.any(Function));
    expect(emblaHandlers.select).toHaveLength(0);
    expect(emblaHandlers.reInit).toHaveLength(0);
  });

  it("方向键触发翻页并阻止默认行为，其它按键不响应", () => {
    const { container, unmount } = renderComponent(carouselTree());
    const region = container.querySelector("[data-slot='carousel']") as HTMLElement;

    const left = new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true });
    act(() => {
      region.dispatchEvent(left);
    });
    expect(emblaApi.scrollPrev).toHaveBeenCalledTimes(1);
    expect(emblaApi.scrollNext).not.toHaveBeenCalled();
    expect(left.defaultPrevented).toBe(true);

    const right = new KeyboardEvent("keydown", {
      key: "ArrowRight",
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      region.dispatchEvent(right);
    });
    expect(emblaApi.scrollPrev).toHaveBeenCalledTimes(1);
    expect(emblaApi.scrollNext).toHaveBeenCalledTimes(1);
    expect(right.defaultPrevented).toBe(true);

    const other = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    act(() => {
      region.dispatchEvent(other);
    });
    expect(emblaApi.scrollPrev).toHaveBeenCalledTimes(1);
    expect(emblaApi.scrollNext).toHaveBeenCalledTimes(1);
    expect(other.defaultPrevented).toBe(false);

    unmount();
  });

  it("不可滚动时按钮禁用且点击无效，可滚动后点击翻页", () => {
    const { container, unmount } = renderComponent(carouselTree());
    const prev = queryButton(container, "carousel-previous");
    const next = queryButton(container, "carousel-next");

    expect(prev.disabled).toBe(true);
    act(() => {
      prev.click();
      next.click();
    });
    expect(emblaApi.scrollPrev).not.toHaveBeenCalled();
    expect(emblaApi.scrollNext).not.toHaveBeenCalled();

    // 滑到可滚动位置：按钮启用后可翻页
    emblaPrevScrollable = true;
    emblaNextScrollable = true;
    act(() => fireEmblaEvent("select"));
    expect(prev.disabled).toBe(false);
    expect(next.disabled).toBe(false);

    act(() => {
      prev.click();
      next.click();
    });
    expect(emblaApi.scrollPrev).toHaveBeenCalledTimes(1);
    expect(emblaApi.scrollNext).toHaveBeenCalledTimes(1);

    unmount();
  });

  it("垂直方向使用列布局与垂直定位类名", () => {
    const { container, unmount } = renderComponent(carouselTree({ orientation: "vertical" }));

    const track = container.querySelector("[data-slot='carousel-content']")?.firstElementChild as HTMLElement;
    expect(track.className).toContain("flex-col");
    expect(track.className).toContain("-mt-4");
    expect(track.className).not.toContain("-ml-4");

    const item = container.querySelector("[data-slot='carousel-item']");
    expect(item?.className).toContain("pt-4");
    expect(item?.className).not.toContain("pl-4");

    const prev = queryButton(container, "carousel-previous");
    expect(prev.className).toContain("-top-12");
    expect(prev.className).toContain("rotate-90");
    expect(prev.className).not.toContain("-left-12");

    const next = queryButton(container, "carousel-next");
    expect(next.className).toContain("-bottom-12");
    expect(next.className).toContain("rotate-90");
    expect(next.className).not.toContain("-right-12");

    unmount();
  });

  it("orientation 传入无效值时按 opts.axis 推断朝向（源码运行时兜底分支）", () => {
    // `orientation` 类型上仅允许 "horizontal" | "vertical"，但组件源码保留了
    // 「未给出有效 orientation 时按 opts.axis 推断」的运行时兜底（JS 调用方可达），
    // 故此处以空串构造该输入，断言兜底推断出垂直朝向。
    const invalidOrientation = "" as unknown as CarouselProps["orientation"];
    const { container, unmount } = renderComponent(
      carouselTree({ orientation: invalidOrientation, opts: { axis: "y" } }),
    );

    const track = container.querySelector("[data-slot='carousel-content']")?.firstElementChild as HTMLElement;
    expect(track.className).toContain("flex-col");
    expect(track.className).toContain("-mt-4");
    expect(queryButton(container, "carousel-previous").className).toContain("rotate-90");

    unmount();
  });

  it("脱离 Carousel 使用子组件时立即抛出上下文错误", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    let message = "";
    try {
      act(() => {
        root.render(<CarouselContent />);
      });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }

    expect(message).toContain("useCarousel must be used within a <Carousel />");
    expect(container.querySelector("[data-slot='carousel-content']")).toBeNull();

    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("opts 与 orientation 合并为 embla axis 后透传，plugins 原样透传", () => {
    const plugin = {
      name: "test-plugin",
      options: {},
      init: () => {},
      destroy: () => {},
    } as NonNullable<CarouselProps["plugins"]>[number];

    const horizontal = renderComponent(carouselTree({ opts: { loop: true, align: "start" }, plugins: [plugin] }));
    expect(emblaHookCalls[0]?.[0]).toEqual({ loop: true, align: "start", axis: "x" });
    expect(emblaHookCalls[0]?.[1]).toEqual([plugin]);
    horizontal.unmount();

    // orientation=vertical 决定 axis，且覆盖 opts 中显式传入的 axis
    const vertical = renderComponent(carouselTree({ orientation: "vertical", opts: { axis: "x" } }));
    expect(emblaHookCalls.at(-1)?.[0]).toEqual({ axis: "y" });
    vertical.unmount();
  });
});
