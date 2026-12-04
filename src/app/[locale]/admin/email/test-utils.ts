/// <reference lib="dom" />

/**
 * 邮件管理 UI 测试共享装配：happy-dom 注册与最小渲染器。
 *
 * @remarks 测试基建模块（`test-utils.ts` 后缀豁免同名测试）；仅在 `*.test.tsx`
 * 中导入。集中注册避免每个用例重复大段样板，同时避免相似代码门禁告警。
 */
import { afterEach } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // 已在其他测试注册
}
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

/** 注册每个用例后的 DOM 清理。 */
export function registerDomCleanup(): void {
  afterEach(() => {
    document.body.innerHTML = "";
  });
}

/** 时间线尝试用例数据。 */
export interface UiAttempt {
  id: string;
  providerName: string;
  priority: number;
  attemptNo: number;
  status: "accepted" | "failed" | "skipped";
  errorCode: string | null;
  durationMs: number;
  createdAt: string;
}

/**
 * 构造一条时间线尝试（默认成功）。
 *
 * @param id - 记录 ID
 * @param providerName - 账号名
 * @param overrides - 覆盖字段
 * @returns 尝试数据
 */
export function makeAttempt(
  id: string,
  providerName: string,
  overrides: Partial<UiAttempt> = {},
): UiAttempt {
  return {
    id,
    providerName,
    priority: 1,
    attemptNo: 1,
    status: "accepted",
    errorCode: null,
    durationMs: 80,
    createdAt: "2026-12-03T10:00:00.000Z",
    ...overrides,
  };
}

/**
 * 把 React 元素渲染进独立容器并返回卸载句柄。
 *
 * @param element - 待渲染元素
 * @returns 容器与卸载函数
 */
export async function renderIntoBody(element: React.ReactElement): Promise<{
  container: HTMLDivElement;
  unmount(): Promise<void>;
}> {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(element);
  });
  await act(async () => {});
  return {
    container,
    async unmount() {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}
