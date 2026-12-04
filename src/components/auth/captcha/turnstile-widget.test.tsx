/// <reference lib="dom" />

/**
 * TurnstileWidget 单测：脚本就绪时按 siteKey 渲染，token/清除/重置回调接线正确，
 * 卸载时移除 widget；脚本被拦（CSP/广告拦截）时渲染可见失败态并可重试。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const captchaCopy = {
  "captcha.loadFailed": "人机验证组件未能加载。",
  "captcha.retry": "重试",
};

mock.module("next-intlayer", () => ({
  useIntlayer: () => captchaCopy,
}));

mock.module("@/components/theme-provider", () => ({
  useTheme: () => ({ preference: "system", resolvedMode: "light", setPreference: () => {} }),
}));

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const { TurnstileWidget } = await import("./turnstile-widget");

interface CapturedOptions {
  sitekey: string;
  theme?: string;
  action?: string;
  callback: (token: string) => void;
  "expired-callback"?: () => void;
  "error-callback"?: (errorCode?: string) => void;
}

const mockRender = mock((_el: HTMLElement, _options: CapturedOptions) => "widget-1");
const mockReset = mock((_id: string) => {});
const mockRemove = mock((_id: string) => {});

const widgetApi = { render: mockRender, reset: mockReset, remove: mockRemove };

/** 渲染组件并返回卸载函数与回调桩 */
async function mountWidget() {
  const setToken = mock((_token: string) => {});
  const clearToken = mock(() => {});
  let resetFn: (() => void) | null = null;
  const setReset = mock((fn: (() => void) | null) => {
    resetFn = fn;
  });

  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      React.createElement(TurnstileWidget, {
        siteKey: "site-key-1",
        setToken,
        clearToken,
        setReset,
      }),
    );
  });
  return { root, setToken, clearToken, setReset, getResetFn: () => resetFn };
}

beforeEach(() => {
  mockRender.mockClear();
  mockReset.mockClear();
  mockRemove.mockClear();
  document.body.innerHTML = "";
  document.getElementById("cf-turnstile-script")?.remove();
  window.turnstile = widgetApi;
});

describe("TurnstileWidget", () => {
  it("按 siteKey 渲染并把 token/过期/错误回调接到官方 render props", async () => {
    const { root, setToken, clearToken, setReset, getResetFn } = await mountWidget();

    expect(mockRender).toHaveBeenCalledTimes(1);
    const [element, options] = mockRender.mock.calls[0]!;
    expect(element).toBeInstanceOf(HTMLElement);
    expect(options.sitekey).toBe("site-key-1");
    expect(options.theme).toBe("light");
    // 服务端 expectedAction 必须与此一致，否则 token 被拒（审计 F7）
    expect(options.action).toBe("auth");

    await act(async () => {
      options.callback("token-1");
      options["expired-callback"]?.();
      options["error-callback"]?.();
    });
    expect(setToken).toHaveBeenCalledWith("token-1");
    expect(clearToken).toHaveBeenCalledTimes(2);

    // 表单失败调用 reset → turnstile.reset(widgetId)
    const resetFn = getResetFn();
    expect(resetFn).not.toBeNull();
    await act(async () => {
      (resetFn as unknown as () => void)();
    });
    expect(mockReset).toHaveBeenCalledWith("widget-1");

    await act(async () => {
      root.unmount();
    });
    expect(mockRemove).toHaveBeenCalledWith("widget-1");
    expect(setReset).toHaveBeenCalledWith(null);
  });

  it("挑战帧报错（域名未登记/网络拦截）时展示带错误码的可重试失败态，重试后重建控件", async () => {
    const { root, clearToken } = await mountWidget();
    const [, options] = mockRender.mock.calls[0]!;

    await act(async () => {
      options["error-callback"]?.("110200");
    });

    // 官方控件只留一句报错，用户无从重试 ⇒ 必须换成统一失败态
    expect(clearToken).toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("人机验证组件未能加载");
    // 错误码让运维区分「站点键未授权当前域名」（110200）与网络拦截
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("(110200)");
    expect(document.querySelector('[data-slot="turnstile-widget"]')?.hasAttribute("hidden")).toBe(true);

    const retry = [...document.querySelectorAll("button")].find((button) => button.textContent === "重试");
    expect(retry).toBeDefined();
    await act(async () => {
      retry?.click();
    });

    expect(mockRender).toHaveBeenCalledTimes(2);
    expect(document.querySelector('[role="alert"]')).toBeNull();
    expect(document.querySelector('[data-slot="turnstile-widget"]')?.hasAttribute("hidden")).toBe(false);

    await act(async () => {
      root.unmount();
    });
  });

  it("脚本被拦时渲染可见失败态（不再静默空白），重试后恢复渲染", async () => {
    // 脚本已在文档里但加载失败：loader 复用既有 script 并监听 error
    window.turnstile = undefined;
    const script = document.createElement("script");
    script.id = "cf-turnstile-script";
    document.head.appendChild(script);

    const { clearToken } = await mountWidget();

    await act(async () => {
      script.dispatchEvent(new Event("error"));
    });

    const alert = document.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert?.textContent).toContain("人机验证组件未能加载");
    expect(clearToken).toHaveBeenCalled();
    expect(mockRender).not.toHaveBeenCalled();
    expect(document.querySelector('[data-slot="turnstile-widget"]')?.hasAttribute("hidden")).toBe(true);

    // 恢复网络后点重试：脚本 load → 重新 render
    window.turnstile = widgetApi;
    const retry = [...document.querySelectorAll("button")].find((button) => button.textContent === "重试");
    expect(retry).toBeDefined();
    await act(async () => {
      retry?.click();
    });
    await act(async () => {
      script.dispatchEvent(new Event("load"));
    });

    expect(mockRender).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[role="alert"]')).toBeNull();
    expect(document.querySelector('[data-slot="turnstile-widget"]')?.hasAttribute("hidden")).toBe(false);
  });

  it("脚本加载完成但全局 API 缺失：显式失败态（审计 F3）", async () => {
    // 广告拦截器/企业代理可能替换脚本内容：script 触发 load 但 window.turnstile 不存在
    window.turnstile = undefined;
    const script = document.createElement("script");
    script.id = "cf-turnstile-script";
    document.head.appendChild(script);

    const { clearToken } = await mountWidget();
    await act(async () => {
      script.dispatchEvent(new Event("load"));
    });

    const alert = document.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert?.textContent).toContain("(api_missing)");
    expect(clearToken).toHaveBeenCalled();
    expect(mockRender).not.toHaveBeenCalled();
    expect(document.querySelector('[data-slot="turnstile-widget"]')?.hasAttribute("hidden")).toBe(true);
  });
});
