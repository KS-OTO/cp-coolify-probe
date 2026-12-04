/// <reference lib="dom" />

/**
 * useIsMobile hook 测试（src/hooks/use-mobile.ts）
 *
 * - 初始未确定（SSR 阶段返回 false）
 * - 挂载后按 window.innerWidth 判定（<768 = 移动端）
 * - matchMedia change 事件触发重新判定
 */
import { describe, it, expect, beforeEach } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act, useEffect } from "react";

import { createRoot } from "react-dom/client";

import { useIsMobile } from "./use-mobile";

function renderHook() {
  let isMobileValue: boolean | null = null;
  function Probe() {
    const isMobile = useIsMobile();
    // 合规捕获：effect 中写外部变量
    useEffect(() => {
      isMobileValue = isMobile;
    });
    return null;
  }
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(Probe));
  });
  return {
    getValue: () => isMobileValue,
    unmount: () => {
      act(() => {
        root.unmount();
      });
      document.body.removeChild(container);
    },
  };
}

/** 模拟 matchMedia（happy-dom 可能缺失） */
function stubMatchMedia(initialMatches: boolean, innerWidth: number) {
  let matches = initialMatches;
  const listeners = new Set<(e: { matches: boolean }) => void>();
  const mql = {
    get matches() {
      return matches;
    },
    addEventListener: (_type: string, cb: (e: { matches: boolean }) => void) => {
      listeners.add(cb);
    },
    removeEventListener: (_type: string, cb: (e: { matches: boolean }) => void) => {
      listeners.delete(cb);
    },
    dispatchEvent: () => true,
  };
  // @ts-expect-error - 测试环境覆写
  window.matchMedia = (query: string) => {
    expect(query).toBe("(max-width: 767px)");
    return mql;
  };
  // @ts-expect-error - 测试环境覆写
  const innerWidthRef = { value: innerWidth };
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    get: () => innerWidthRef.value,
  });
  return {
    setMatches(next: boolean, nextWidth?: number) {
      matches = next;
      if (nextWidth !== undefined) innerWidthRef.value = nextWidth;
      for (const cb of listeners) cb({ matches: next });
    },
  };
}

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("useIsMobile（移动端判定）", () => {
  it("桌面宽度（innerWidth ≥ 768）→ false", () => {
    stubMatchMedia(false, 1024);
    const { getValue, unmount } = renderHook();
    expect(getValue()).toBe(false);
    unmount();
  });

  it("移动宽度（innerWidth < 768）→ true", () => {
    stubMatchMedia(true, 375);
    const { getValue, unmount } = renderHook();
    expect(getValue()).toBe(true);
    unmount();
  });

  it("matchMedia change 事件触发后更新判定", () => {
    const media = stubMatchMedia(false, 1024);
    const { getValue, unmount } = renderHook();
    expect(getValue()).toBe(false);

    act(() => {
      media.setMatches(true, 375);
    });
    expect(getValue()).toBe(true);
    unmount();
  });
});
