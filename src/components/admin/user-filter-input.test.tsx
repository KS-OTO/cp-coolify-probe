/// <reference lib="dom" />

/**
 * 用户故事：
 * L4 审计页用户筛选（#125）——审计对象是无界用户集合，筛选必须用自由输入框
 * （原「前 100 位用户」下拉随规模失效）。行为契约：
 * 输入防抖提交 / 连续输入只提交末值 / 清空按钮一键回全部 / 外部重置同步草稿。
 */
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

mock.module("next-intlayer", () => ({
  useIntlayer: () => ({ "admin-pages.clearFilter": "清空筛选" }),
}));

import { UserFilterInput } from "./user-filter-input";

afterEach(() => {
  document.body.innerHTML = "";
});

/** 受控输入写入（React 受控组件需原生 setter + input 事件） */
function setInputValue(el: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

/** 等待防抖计时器触发（debounceMs=0 仍为宏任务；3 处用例共用同一时序） */
const flush = () => {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, 50);
  return promise;
};

interface MountHandle {
  input: () => HTMLInputElement;
  clearButton: () => HTMLButtonElement | null;
  /** 受控重挂载（模拟父级 value 重置） */
  rerender: (value: string) => Promise<void>;
  unmount: () => Promise<void>;
}

/** 挂载受控组件（rerender 以最新 value 重渲染，模拟父级状态） */
async function mount(value: string, onChange: (v: string) => void, debounceMs = 0): Promise<MountHandle> {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const render = (v: string) =>
    act(async () => {
      root.render(
        React.createElement(UserFilterInput, {
          value: v,
          onChange,
          placeholder: "用户 ID",
          id: "user-filter",
          debounceMs,
        }),
      );
    });
  await render(value);
  return {
    input: () => container.querySelector<HTMLInputElement>("#user-filter") as HTMLInputElement,
    clearButton: () => container.querySelector<HTMLButtonElement>("button[aria-label='清空筛选']"),
    rerender: (v: string) => render(v),
    unmount: async () => {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    },
  };
}

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("UserFilterInput（#125 审计页用户筛选输入框）", () => {
  it("输入防抖后提交末值（连续输入只提交一次且为最新值）", async () => {
    const onChange = mock(() => {});
    const h = await mount("", onChange);

    await act(async () => {
      setInputValue(h.input(), "u");
      setInputValue(h.input(), "u1");
      setInputValue(h.input(), "u12");
    });
    await flush();

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith("u12");
    await h.unmount();
  });

  it("清空按钮：非空草稿时可见可点，点击后提交空值（回到「全部」）并清空输入框", async () => {
    const onChange = mock(() => {});
    const h = await mount("", onChange);

    // 空草稿：占位不可见（invisible 占位防布局跳动，visibility:hidden 不可点击）
    expect(h.clearButton()?.className).toContain("invisible");
    await act(async () => {
      setInputValue(h.input(), "u1");
    });
    await flush();
    expect(h.clearButton()?.className).not.toContain("invisible");

    await act(async () => {
      h.clearButton()?.click();
    });
    await flush();
    expect(onChange).toHaveBeenLastCalledWith("");
    expect(h.input().value).toBe("");
    await h.unmount();
  });

  it("外部 value 重置时同步输入框（父级受控语义，如页面重置筛选）", async () => {
    const onChange = mock(() => {});
    const h = await mount("u1", onChange);
    expect(h.input().value).toBe("u1");

    await h.rerender("");
    expect(h.input().value).toBe("");
    await h.unmount();
  });

  it("初始 value 回显（受控入参）", async () => {
    const onChange = mock(() => {});
    const h = await mount("u42", onChange);
    expect(h.input().value).toBe("u42");
    await h.unmount();
  });
});
