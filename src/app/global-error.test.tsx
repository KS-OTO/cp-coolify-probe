import React from "react";

/**
 * 用户故事：
 * 作为国际化 SaaS 系统，当 Root Layout 自身崩溃时，
 * 全局错误边界应自含 <html><body> 结构，不使用 antd（因其依赖已不可用），
 * 呈现简洁的错误信息和重新加载按钮，并尝试通过 aegis 上报错误。
 */
import { describe, it, expect, mock, afterEach } from "bun:test";

import { createRoot } from "react-dom/client";
// eslint-disable-next-line no-restricted-imports
import { renderToStaticMarkup } from "react-dom/server";

import GlobalError from "./global-error";

describe("GlobalError（全局兜底错误边界）", () => {
  afterEach(() => {
    delete (globalThis as Record<string, unknown>).aegis;
  });

  /** 将组件渲染为 HTML 字符串并解析为 DocumentFragment */
  function renderToDOM(element: React.ReactElement) {
    const html = renderToStaticMarkup(element);
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, "text/html");
    return doc;
  }

  it("应自含 <html> 元素", () => {
    const error = new Error("Root Layout 崩溃");
    const reset = mock(() => {});
    const doc = renderToDOM(
      React.createElement(GlobalError, {
        error: error as Error & { digest?: string },
        reset,
      }),
    );

    expect(doc.documentElement.tagName, "应存在 html 元素").toBe("HTML");
  });

  it("html lang 跟随 documentElement.lang（zh 映射中文兜底）", () => {
    const prevLang = document.documentElement.lang;
    document.documentElement.lang = "zh-CN";
    const error = new Error("Root Layout 崩溃");
    const reset = mock(() => {});
    const doc = renderToDOM(
      React.createElement(GlobalError, {
        error: error as Error & { digest?: string },
        reset,
      }),
    );

    expect(doc.documentElement.getAttribute("lang")).toBe("zh-CN");
    expect(doc.body.textContent).toContain("应用出现严重错误");
    document.documentElement.lang = prevLang;
  });

  it("en 文档语言映射英文兜底文案（前端审查 P3）", () => {
    const prevLang = document.documentElement.lang;
    document.documentElement.lang = "en";
    const error = new Error("Root Layout 崩溃");
    const reset = mock(() => {});
    const doc = renderToDOM(
      React.createElement(GlobalError, {
        error: error as Error & { digest?: string },
        reset,
      }),
    );

    expect(doc.documentElement.getAttribute("lang")).toBe("en");
    expect(doc.body.textContent).toContain("Something went wrong");
    document.documentElement.lang = prevLang;
  });

  it("应包含 <body> 元素", () => {
    const error = new Error("Root Layout 崩溃");
    const reset = mock(() => {});
    const doc = renderToDOM(
      React.createElement(GlobalError, {
        error: error as Error & { digest?: string },
        reset,
      }),
    );

    expect(doc.body, "应存在 body 元素").not.toBeNull();
  });

  it("应显示错误标题「应用出现严重错误」", () => {
    document.documentElement.lang = "zh-CN";
    const error = new Error("严重错误");
    const reset = mock(() => {});
    const doc = renderToDOM(
      React.createElement(GlobalError, {
        error: error as Error & { digest?: string },
        reset,
      }),
    );

    expect(doc.body.textContent).toContain("应用出现严重错误");
  });

  it("不向用户展示 error.message（安全：仅固定文案 + 事件编号）", () => {
    document.documentElement.lang = "zh-CN";
    const error = new Error("Critical: DB connection lost");
    error.digest = "abc123";
    const reset = mock(() => {});
    const doc = renderToDOM(
      React.createElement(GlobalError, {
        error: error as Error & { digest?: string },
        reset,
      }),
    );

    // 2026-08 安全审查：生产错误可能含 DB/路径/服务名等实现细节——用户侧仅固定文案
    expect(doc.body.textContent).not.toContain("Critical: DB connection lost");
    expect(doc.body.textContent).toContain("页面加载失败");
    expect(doc.body.textContent).toContain("abc123");
  });

  it("错误无 digest 时不渲染事件编号", () => {
    document.documentElement.lang = "zh-CN";
    const error = new Error();
    const reset = mock(() => {});
    const doc = renderToDOM(
      React.createElement(GlobalError, {
        error: error as Error & { digest?: string },
        reset,
      }),
    );

    expect(doc.body.textContent).toContain("页面加载失败");
    expect(doc.body.textContent).not.toContain("事件编号");
  });

  it("应渲染「重新加载」按钮", () => {
    document.documentElement.lang = "zh-CN";
    const error = new Error("test");
    const reset = mock(() => {});
    const doc = renderToDOM(
      React.createElement(GlobalError, {
        error: error as Error & { digest?: string },
        reset,
      }),
    );

    const button = doc.body.querySelector("button");
    expect(button, "应存在按钮").not.toBeNull();
    expect(button!.textContent).toBe("重新加载");
  });

  it("不应使用 antd 组件结构", () => {
    const error = new Error("test");
    const reset = mock(() => {});
    const doc = renderToDOM(
      React.createElement(GlobalError, {
        error: error as Error & { digest?: string },
        reset,
      }),
    );

    // antd 组件通常有特定的 class 或 data 属性
    // 验证没有 antd 相关的 class
    const antdElements = doc.body.querySelectorAll("[class*='ant-']");
    expect(antdElements.length).toBe(0);
  });

  it("错误页面应包含 h1 标签", () => {
    const error = new Error("test");
    const reset = mock(() => {});
    const doc = renderToDOM(
      React.createElement(GlobalError, {
        error: error as Error & { digest?: string },
        reset,
      }),
    );

    const h1 = doc.body.querySelector("h1");
    expect(h1, "应存在 h1 标签").not.toBeNull();
  });

  it("zh-HK 文档语言映射繁体兜底文案（前端审查 P3）", () => {
    const prevLang = document.documentElement.lang;
    document.documentElement.lang = "zh-HK";
    const error = new Error("Root Layout 崩溃");
    error.digest = "hk001";
    const reset = mock(() => {});
    const doc = renderToDOM(
      React.createElement(GlobalError, {
        error: error as Error & { digest?: string },
        reset,
      }),
    );

    expect(doc.documentElement.getAttribute("lang")).toBe("zh-HK");
    expect(doc.body.textContent).toContain("應用出現嚴重錯誤");
    expect(doc.body.textContent).toContain("事件編號：");
    document.documentElement.lang = prevLang;
  });

  it("挂载后经 useEffect 向 aegis 上报错误并 console 记录", async () => {
    const error = new Error("Root Layout 崩溃") as Error & { digest?: string };
    const reported: Error[] = [];
    (globalThis as Record<string, unknown>).aegis = { error: (err: Error) => reported.push(err) };
    const container = document.createElement("div");
    document.body.appendChild(container);
    const originalConsoleError = console.error;
    const consoleErrors: unknown[][] = [];
    console.error = (...args: unknown[]) => {
      consoleErrors.push(args);
    };
    const root = createRoot(container);
    try {
      await React.act(() => {
        root.render(React.createElement(GlobalError, { error, reset: () => {} }));
      });
    } finally {
      console.error = originalConsoleError;
      root.unmount();
      container.remove();
    }

    expect(reported).toEqual([error]);
    expect(consoleErrors.some((args) => String(args[0]).includes("[GlobalError]"))).toBe(true);
  });

  it("aegis 上报抛错时静默兜底（不阻塞错误页渲染）", async () => {
    const prevLang = document.documentElement.lang;
    document.documentElement.lang = "zh-CN";
    const error = new Error("Root Layout 崩溃") as Error & { digest?: string };
    (globalThis as Record<string, unknown>).aegis = {
      error: () => {
        throw new Error("aegis 不可用");
      },
    };
    const container = document.createElement("div");
    document.body.appendChild(container);
    const originalConsoleError = console.error;
    console.error = () => {};
    const root = createRoot(container);
    try {
      await React.act(() => {
        root.render(React.createElement(GlobalError, { error, reset: () => {} }));
      });
      // 卸载前断言：unmount 会清空容器
      expect(container.textContent).toContain("应用出现严重错误");
    } finally {
      console.error = originalConsoleError;
      document.documentElement.lang = prevLang;
      root.unmount();
      container.remove();
    }
  });
});
