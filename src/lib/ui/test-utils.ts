/**
 * React 页面测试渲染/交互工具（测试基建，豁免同名测试门禁）。
 *
 * 放在 `src/` 而非 `tests/`：OAuth 等 src 内 test-utils 需要在 Docker
 * 类型检查（不携带 tests/）下仍可解析；生产 bundle 不引用本模块。
 */
import React, { act } from "react";

import { createRoot } from "react-dom/client";

(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

/** 将元素挂载到新容器（渲染与卸载拆开，避免整段测试挂载样板重复） */
function mountRoot(ui: React.ReactElement) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(ui);
  });
  return { container, root };
}

/** 卸载并移除容器 */
function unmountRoot(handle: { container: HTMLDivElement; root: ReturnType<typeof createRoot> }) {
  act(() => handle.root.unmount());
  document.body.removeChild(handle.container);
}

/**
 * 渲染受控组件并返回容器/卸载函数（页面测试共用）。
 *
 * @param ui - React 元素
 * @returns 容器与卸载函数
 */
export function renderComponent(ui: React.ReactElement) {
  const handle = mountRoot(ui);
  return {
    container: handle.container,
    unmount: () => unmountRoot(handle),
  };
}

/**
 * 原生 setter + input 事件（React 受控组件）。
 *
 * @param el - 输入元素
 * @param value - 新值
 */
export function setValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto =
    el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

/**
 * 点击元素（mouse 事件）。
 *
 * @param el - 目标元素
 */
export function click(el: Element): void {
  el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
}

/**
 * 查询元素，缺失即抛错。
 *
 * @param root - 查询根
 * @param selector - CSS 选择器
 * @returns 元素
 */
export function queryOrThrow<T extends Element>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error("not found: " + selector);
  return el;
}
