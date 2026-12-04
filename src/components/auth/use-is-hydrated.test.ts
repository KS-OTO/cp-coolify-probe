/// <reference lib="dom" />

/**
 * useIsHydrated hook 测试。
 *
 * - 客户端挂载后返回 true（getSnapshot）
 * - SSR 渲染时返回 false（getServerSnapshot），保证客户端专属读取安全
 */
import { describe, it, expect } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  /* 已注册（--isolate 独立运行时由此自注册 DOM） */
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// react-dom/client 必须在 happy-dom 全局注册后加载（模块加载时检测
// "oninput" in document，先于注册加载会让 onChange 输入事件失效）
const { createRoot } = await import("react-dom/client");

import React, { act, useEffect } from "react";

import { renderToStaticMarkup } from "react-dom/server";

import { useIsHydrated } from "./use-is-hydrated";

function renderHook() {
  let value: boolean | null = null;
  // 合规捕获：effect 中上报（React Compiler 禁止渲染期写外部变量）
  function Probe({ onResult }: { onResult: (v: boolean | null) => void }) {
    const hydrated = useIsHydrated();
    useEffect(() => {
      onResult(hydrated);
    });
    return null;
  }
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      React.createElement(Probe, {
        onResult: (v) => {
          value = v;
        },
      }),
    );
  });
  return {
    getValue: () => value,
    unmount: () => {
      act(() => {
        root.unmount();
      });
      document.body.removeChild(container);
    },
  };
}

describe("useIsHydrated", () => {
  it("客户端挂载后返回 true", () => {
    const { getValue, unmount } = renderHook();
    expect(getValue()).toBe(true);
    unmount();
  });

  it("SSR（服务端快照）渲染返回 false", () => {
    // SSR：renderToStaticMarkup 不执行 effect——断言渲染输出而非外部捕获
    function SsrProbe() {
      const value = useIsHydrated();
      return React.createElement("span", { "data-hydrated": String(value) });
    }
    const html = renderToStaticMarkup(React.createElement(SsrProbe));
    expect(html).toContain('data-hydrated="false"');
  });
});
