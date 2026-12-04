/// <reference lib="dom" />

/**
 * 用户故事：
 * 作为国际化 SaaS 系统，错误边界组件在子页面/布局抛出未捕获错误时，
 * 应以 shadcn 错误状态呈现友好的错误提示，提供「重试」按钮触发重新渲染，
 * 并通过 aegis-web-sdk（reportAllError）上报错误。
 *
 * 实现说明：
 * - 使用 happy-dom + createRoot/act 渲染，使 useEffect（aegis 上报）
 *   与 onClick（reset 绑定）可被真实触发并断言。
 */
import { describe, it, expect, mock, afterEach } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

// 2026-08 错误页状态族重构：error.tsx 消费 error-pages 字典 + useLocale
mock.module("next-intlayer", () => ({
  useIntlayer: (key: string) => {
    if (key === "error-pages") {
      return {
        pageErrorStatusLabel: "错误 500",
        pageErrorTitle: "页面出错了",
        pageErrorDescription: "抱歉，页面加载失败，请重试",
        pageErrorRetry: "重试",
        backHome: "返回首页",
      };
    }
    return {};
  },
  useLocale: () => ({ locale: "zh-CN", availableLocales: ["zh-CN", "zh-HK", "en"], setLocale: () => {} }),
}));
mock.module("intlayer", () => ({
  getLocalizedUrl: (path: string, locale: string) => (path === "/" ? `/${locale}` : `/${locale}${path}`),
}));

import RootError from "./error";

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

describe("RootError（错误边界组件）", () => {
  afterEach(() => {
    delete (globalThis as Record<string, unknown>).aegis;
    document.body.innerHTML = "";
  });

  it("应渲染错误状态容器（shadcn 错误布局）", () => {
    const error = new Error("测试错误消息");
    const reset = mock(() => {});
    const { container, unmount } = renderComponent(
      React.createElement(RootError, {
        error: error as Error & { digest?: string },
        reset,
      }),
    );
    expect(container.querySelector("h1")).not.toBeNull();
    // 2026-08 状态族重构：destructive Badge 状态标签 + 装饰 500（无三角图标）
    expect(container.textContent).toContain("错误 500");
    const decor = Array.from(container.querySelectorAll('[aria-hidden="true"]')).find(
      (el) => el.textContent?.trim() === "500",
    );
    expect(decor).not.toBeNull();
    unmount();
  });

  it("应显示错误标题「页面出错了」", () => {
    const error = new Error("测试错误消息");
    const reset = mock(() => {});
    const { container, unmount } = renderComponent(
      React.createElement(RootError, {
        error: error as Error & { digest?: string },
        reset,
      }),
    );
    expect(container.querySelector("h1")?.textContent).toContain("页面出错了");
    unmount();
  });

  it("应显示错误提示文案", () => {
    const error = new Error("数据库连接超时");
    const reset = mock(() => {});
    const { container, unmount } = renderComponent(
      React.createElement(RootError, {
        error: error as Error & { digest?: string },
        reset,
      }),
    );
    expect(container.textContent).toContain("抱歉，页面加载失败，请重试");
    unmount();
  });

  it("错误无 message 时不应崩溃并仍显示兜底提示", () => {
    const error = new Error();
    error.message = "";
    const reset = mock(() => {});
    expect(() => {
      const { container, unmount } = renderComponent(
        React.createElement(RootError, {
          error: error as Error & { digest?: string },
          reset,
        }),
      );
      expect(container.textContent).toContain("抱歉，页面加载失败，请重试");
      unmount();
    }).not.toThrow();
  });

  it("应渲染「重试」按钮（shadcn Button）", () => {
    const error = new Error("test");
    const reset = mock(() => {});
    const { container, unmount } = renderComponent(
      React.createElement(RootError, {
        error: error as Error & { digest?: string },
        reset,
      }),
    );
    const button = container.querySelector('button[data-slot="button"]');
    expect(button).not.toBeNull();
    expect(button?.textContent).toContain("重试");
    unmount();
  });

  it("点击「重试」按钮应调用 reset", () => {
    const error = new Error("test");
    const reset = mock(() => {});
    const { container, unmount } = renderComponent(
      React.createElement(RootError, {
        error: error as Error & { digest?: string },
        reset,
      }),
    );
    const button = container.querySelector('button[data-slot="button"]') as HTMLButtonElement;
    act(() => {
      button.click();
    });
    expect(reset).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("aegis 存在时应通过 reportAllError 上报错误", () => {
    const reportAllError = mock(() => {});
    (globalThis as Record<string, unknown>).aegis = { reportAllError };

    const error = new Error("需要上报的错误");
    const reset = mock(() => {});
    const { unmount } = renderComponent(
      React.createElement(RootError, {
        error: error as Error & { digest?: string },
        reset,
      }),
    );
    expect(reportAllError).toHaveBeenCalledTimes(1);
    expect(reportAllError).toHaveBeenCalledWith(expect.objectContaining({ msg: "需要上报的错误" }));
    unmount();
  });

  it("aegis 不存在时不应报错", () => {
    delete (globalThis as Record<string, unknown>).aegis;

    const error = new Error("无监控的错误");
    const reset = mock(() => {});
    expect(() => {
      const { unmount } = renderComponent(
        React.createElement(RootError, {
          error: error as Error & { digest?: string },
          reset,
        }),
      );
      unmount();
    }).not.toThrow();
  });
});
