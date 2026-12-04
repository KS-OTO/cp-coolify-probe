import React, { act, useEffect } from "react";

/**
 * 用户故事：
 * 作为国际化 SaaS 系统，主题 Provider 应支持：
 * 1. 暗色/亮色/跟随系统三种主题模式切换
 * 2. 主题偏好持久化到 localStorage
 * 3. 监听系统主题变化（prefers-color-scheme）自动跟随
 * 4. 暴露 useTheme() hook 供子组件获取当前主题状态
 * 5. SSR 与客户端首帧渲染一致（无 hydration mismatch）
 *
 * v2.1.1：自研 Provider（替代 next-themes，消除 FOUC script 渲染告警）。
 * SSR 阶段不读取 localStorage/matchMedia（useState 初值即渲染值），
 * 保证双端产物一致；真实主题在挂载后读取。
 */
import { describe, it, expect, mock, beforeEach, afterEach } from "bun:test";

// eslint-disable-next-line no-restricted-imports
import { renderToStaticMarkup } from "react-dom/server";

import { ThemeProvider, useTheme } from "./theme-provider";

describe("ThemeProvider（主题 Provider 组件）", () => {
  function renderToString(element: React.ReactElement): string {
    return renderToStaticMarkup(element);
  }

  let store: Record<string, string> = {};
  let systemDark = false;

  beforeEach(() => {
    store = {};
    systemDark = false;
    Object.defineProperty(globalThis, "localStorage", {
      value: {
        getItem: mock((key: string) => store[key] ?? null),
        setItem: mock((key: string, value: string) => {
          store[key] = value;
        }),
        removeItem: mock((key: string) => {
          delete store[key];
        }),
      },
      writable: true,
      configurable: true,
    });
    Object.defineProperty(globalThis, "matchMedia", {
      value: mock((query: string) => ({
        matches: query.includes("dark") ? systemDark : false,
        addEventListener: mock(() => {}),
        removeEventListener: mock(() => {}),
      })),
      writable: true,
      configurable: true,
    });
  });

  afterEach(() => {
    delete (globalThis as { localStorage?: unknown }).localStorage;
    delete (globalThis as { matchMedia?: unknown }).matchMedia;
  });

  it("应渲染子组件内容", () => {
    const html = renderToString(React.createElement(ThemeProvider, null, React.createElement("div", null, "Hello")));
    expect(html).toContain("Hello");
  });

  it("默认主题偏好应为 system（初始渲染）", () => {
    const ThemeReader = (): React.ReactElement => {
      const { preference } = useTheme();
      return React.createElement("span", null, preference);
    };

    const html = renderToString(React.createElement(ThemeProvider, null, React.createElement(ThemeReader)));
    expect(html).toContain("system");
  });

  it("可通过 defaultPreference 自定义初始主题偏好", () => {
    const PrefReader = (): React.ReactElement => {
      const { preference } = useTheme();
      return React.createElement("span", null, preference);
    };

    const html = renderToString(
      React.createElement(ThemeProvider, { defaultPreference: "dark" }, React.createElement(PrefReader)),
    );
    expect(html).toContain("dark");
  });

  it("SSR 产物与客户端存储/系统偏好无关（双端一致，防 hydration mismatch）", () => {
    const Reader = (): React.ReactElement => {
      const { preference, resolvedMode } = useTheme();
      return React.createElement("span", null, `${preference}:${resolvedMode}`);
    };

    // 环境 A：存储 dark + 系统暗色
    store.theme = "dark";
    systemDark = true;
    const htmlA = renderToString(React.createElement(ThemeProvider, null, React.createElement(Reader)));
    // 环境 B：存储 light + 系统亮色
    store.theme = "light";
    systemDark = false;
    const htmlB = renderToString(React.createElement(ThemeProvider, null, React.createElement(Reader)));

    // SSR 只依赖 defaultPreference，不读存储/系统 → 产物一致
    expect(htmlA).toBe(htmlB);
  });

  it("defaultPreference=dark 时 SSR 渲染 resolvedMode=dark（确定性）", () => {
    const Reader = (): React.ReactElement => {
      const { resolvedMode } = useTheme();
      return React.createElement("span", null, resolvedMode);
    };

    const html = renderToString(
      React.createElement(ThemeProvider, { defaultPreference: "dark" }, React.createElement(Reader)),
    );
    expect(html).toContain("dark");
  });

  it("component exports should be defined", () => {
    expect(ThemeProvider).toBeDefined();
    expect(useTheme).toBeDefined();
  });
});

describe("ThemeProvider（客户端交互）", () => {
  let store: Record<string, string> = {};
  let systemDark = false;

  beforeEach(() => {
    store = {};
    systemDark = false;
    Object.defineProperty(globalThis, "localStorage", {
      value: {
        getItem: mock((key: string) => store[key] ?? null),
        setItem: mock((key: string, value: string) => {
          store[key] = value;
        }),
        removeItem: mock((key: string) => {
          delete store[key];
        }),
      },
      writable: true,
      configurable: true,
    });
    Object.defineProperty(globalThis, "matchMedia", {
      value: mock((query: string) => ({
        matches: query.includes("dark") ? systemDark : false,
        addEventListener: mock(() => {}),
        removeEventListener: mock(() => {}),
      })),
      writable: true,
      configurable: true,
    });
  });

  afterEach(() => {
    delete (globalThis as { localStorage?: unknown }).localStorage;
    delete (globalThis as { matchMedia?: unknown }).matchMedia;
  });

  it("挂载后读取存储偏好并应用 resolvedMode", async () => {
    store.theme = "dark";
    const { createRoot } = await import("react-dom/client");
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;

    let capturedMode = "light";
    // 合规捕获：effect 中上报（React Compiler 禁止渲染期写外部变量）
    const Reader = ({ onResult }: { onResult: (mode: "light" | "dark") => void }) => {
      const { resolvedMode } = useTheme();
      useEffect(() => {
        onResult(resolvedMode);
      });
      return React.createElement("span", null, resolvedMode);
    };

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(
        React.createElement(
          ThemeProvider,
          null,
          React.createElement(Reader, {
            onResult: (mode) => {
              capturedMode = mode;
            },
          }),
        ),
      );
    });
    act(() => {
      // flush：ThemeProvider effect 读取存储 setPreferenceState 后，Reader 重渲染上报 dark
    });

    expect(capturedMode).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    act(() => root.unmount());
    document.body.removeChild(container);
  });

  it("setPreference 持久化到 localStorage 并更新主题 class", async () => {
    const { createRoot } = await import("react-dom/client");
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;

    let setter: ((next: "light" | "dark" | "system") => void) | null = null;
    // 合规捕获：effect 中上报
    const Reader = () => {
      const { setPreference } = useTheme();
      useEffect(() => {
        setter = setPreference;
      });
      return null;
    };

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(React.createElement(ThemeProvider, null, React.createElement(Reader)));
    });
    act(() => {
      setter?.("dark");
    });

    expect(store.theme).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    act(() => root.unmount());
    document.body.removeChild(container);
  });

  it("system 偏好跟随系统暗色（matchMedia matches=true → dark）", async () => {
    systemDark = true;
    const { createRoot } = await import("react-dom/client");
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;

    let capturedMode = "light";
    // 合规捕获：effect 中上报
    const Reader = ({ onResult }: { onResult: (mode: "light" | "dark") => void }) => {
      const { resolvedMode } = useTheme();
      useEffect(() => {
        onResult(resolvedMode);
      });
      return null;
    };

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(
        React.createElement(
          ThemeProvider,
          null,
          React.createElement(Reader, {
            onResult: (mode) => {
              capturedMode = mode;
            },
          }),
        ),
      );
    });
    act(() => {});

    expect(capturedMode).toBe("dark");
    act(() => root.unmount());
    document.body.removeChild(container);
  });
});
