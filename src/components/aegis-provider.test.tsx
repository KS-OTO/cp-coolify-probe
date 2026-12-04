/// <reference lib="dom" />

/**
 * AegisProvider 测试。
 *
 * 行为契约：
 * - 未配置 NEXT_PUBLIC_TENCENT_RUM_APP_ID（或为占位 "unset"）时不初始化 RUM
 * - 配置后仅初始化一次，参数完整（spa/reportApiSpeed/reportAssetSpeed），
 *   实例挂载到 globalThis.aegis 供错误边界读取
 * - 组件渲染 null（无任何 DOM / script 输出）
 * - 包为 effect 内动态 import（aegis-web-sdk 顶层 polyfill 引用 window，
 *   SSR 静态加载会崩），测试经 mock.module 拦截后 flush 微任务断言
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已全局注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

import appVersion from "../../version.json";

const aegisInstances: object[] = [];

// 注意：Bun 的 mock() 包装 class 会破坏 new 语义，故用普通函数构造器
const AegisMock = mock(function AegisMock(this: unknown, config: object): object {
  aegisInstances.push(config);
  return config;
});

mock.module("aegis-web-sdk", () => ({ default: AegisMock }));

import { AegisProvider } from "./aegis-provider";

afterEach(() => {
  document.body.innerHTML = "";
  aegisInstances.length = 0;
  delete (globalThis as { aegis?: unknown }).aegis;
  delete process.env.NEXT_PUBLIC_TENCENT_RUM_APP_ID;
  delete process.env.NEXT_PUBLIC_TENCENT_RUM_ENV;
});

/** 渲染组件并 flush 动态 import 的微任务/宏任务。 */
async function renderProvider() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(AegisProvider));
  });
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, 0);
  await promise;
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

describe("AegisProvider", () => {
  it("渲染 null（无 DOM 输出）", async () => {
    process.env.NEXT_PUBLIC_TENCENT_RUM_APP_ID = "app-1";
    const { container, unmount } = await renderProvider();
    expect(container.childNodes.length).toBe(0);
    expect(container.querySelector("script")).toBeNull();
    unmount();
  });

  it("未配置 APP ID 时不初始化 RUM", async () => {
    const { unmount } = await renderProvider();
    expect(aegisInstances).toHaveLength(0);
    expect((globalThis as { aegis?: unknown }).aegis).toBeUndefined();
    unmount();
  });

  it("APP ID 为占位 unset 时不初始化 RUM", async () => {
    process.env.NEXT_PUBLIC_TENCENT_RUM_APP_ID = "unset";
    const { unmount } = await renderProvider();
    expect(aegisInstances).toHaveLength(0);
    unmount();
  });

  it("配置 APP ID 时初始化一次并挂载 globalThis.aegis", async () => {
    process.env.NEXT_PUBLIC_TENCENT_RUM_APP_ID = "app-1";
    process.env.NEXT_PUBLIC_TENCENT_RUM_ENV = "development";
    const { unmount } = await renderProvider();
    expect(aegisInstances).toHaveLength(1);
    expect(aegisInstances[0]).toMatchObject({
      id: "app-1",
      uin: "",
      reportApiSpeed: true,
      reportAssetSpeed: true,
      spa: true,
      // #91 新增配置：环境区分 / 版本标识 / 日志类型开关
      env: "development",
      version: appVersion.version,
      blankScreen: true,
      slowApiLog: true,
      pageLoadLog: true,
      api: { reportRequest: true },
    });
    expect((globalThis as { aegis?: unknown }).aegis).toBe(aegisInstances[0]);
    unmount();
  });

  it("NEXT_PUBLIC_TENCENT_RUM_ENV 缺省 → NODE_ENV=test 映射 production（静默）", async () => {
    process.env.NEXT_PUBLIC_TENCENT_RUM_APP_ID = "app-1";
    const warnSpy = mock(() => {});
    const originalWarn = console.warn;
    console.warn = warnSpy;
    try {
      const { unmount } = await renderProvider();
      expect(aegisInstances[0]).toMatchObject({ env: "production" });
      expect(warnSpy).not.toHaveBeenCalled();
      unmount();
    } finally {
      console.warn = originalWarn;
    }
  });

  it("NEXT_PUBLIC_TENCENT_RUM_ENV 非法值 → 回退 production 并告警（#91 去静默）", async () => {
    process.env.NEXT_PUBLIC_TENCENT_RUM_APP_ID = "app-1";
    process.env.NEXT_PUBLIC_TENCENT_RUM_ENV = "staging";
    const warnCalls: string[] = [];
    const originalWarn = console.warn;
    console.warn = (message: string) => warnCalls.push(message);
    try {
      const { unmount } = await renderProvider();
      expect(aegisInstances[0]).toMatchObject({ env: "production" });
      expect(warnCalls.some((m) => m.includes("staging"))).toBe(true);
      unmount();
    } finally {
      console.warn = originalWarn;
    }
  });
});
