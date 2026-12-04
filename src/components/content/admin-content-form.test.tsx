/// <reference lib="dom" />

/**
 * 内容表单原语（`admin-content-form.tsx`）：
 * - Sheet 外壳：标题 / 描述 / 字段渲染，保存按钮取字典默认文案，进行中禁用并换文案；
 * - 标题字段：Label 必填标记 + 受控输入；
 * - 时间窗字段组：两个 datetime-local 输入 + 说明，变更只回填被改的字段；
 * - 启停开关：勾选状态映射为布尔回调。
 */
import { describe, it, expect, mock, beforeAll } from "bun:test";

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
  useIntlayer: (key: string) =>
    key === "admin-pages" ? { "admin-pages.save": "保存", "admin-pages.saving": "保存中..." } : {},
}));

const { ContentActiveField, ContentFormSheet, ContentTitleField, ContentWindowFields, useContentFormSave } =
  await import("./admin-content-form");

/** 渲染任意节点并返回容器与卸载函数 */
function render(node: React.ReactNode) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(node);
  });
  return {
    container,
    unmount: () => {
      act(() => {
        root.unmount();
      });
      container.remove();
    },
  };
}

beforeAll(() => {
  // happy-dom 不实现 ResizeObserver：Radix Sheet/Checkbox 依赖它
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

describe("ContentFormSheet", () => {
  it("渲染标题、描述与字段，保存按钮可用", () => {
    const onSave = mock(() => {});
    const { container, unmount } = render(
      React.createElement(
        ContentFormSheet,
        {
          open: true,
          onOpenChange: () => {},
          title: "新建 Banner",
          description: "填写后保存",
          saving: false,
          contentClassName: "sm:max-w-lg",
          onSave,
        },
        React.createElement("p", null, "字段区"),
      ),
    );

    const trigger = Array.from(container.ownerDocument.querySelectorAll("button")).find(
      (button) => button.textContent === "保存",
    );
    expect(trigger).toBeDefined();
    expect(container.ownerDocument.body.textContent?.includes("填写后保存") ?? false).toBe(true);
    act(() => {
      trigger?.click();
    });
    expect(onSave).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("保存进行中：按钮禁用并展示进行中文案", () => {
    const { container, unmount } = render(
      React.createElement(ContentFormSheet, {
        open: true,
        onOpenChange: () => {},
        title: "编辑",
        description: "进行中",
        saving: true,
        contentClassName: "sm:max-w-lg",
        onSave: () => {},
        children: null,
      }),
    );

    const busy = Array.from(container.ownerDocument.querySelectorAll("button")).find(
      (button) => button.textContent === "保存中...",
    );
    expect(busy?.disabled).toBe(true);
    unmount();
  });
});

describe("ContentTitleField", () => {
  it("Label 带必填标记，输入回填值", () => {
    const onValueChange = mock(() => {});
    const { container, unmount } = render(
      React.createElement(ContentTitleField, {
        id: "banner-title",
        label: "标题",
        value: "春季活动",
        onValueChange,
      }),
    );

    const label = container.ownerDocument.querySelector("label[for='banner-title']");
    expect(label?.textContent).toContain("*");
    const input = container.ownerDocument.querySelector<HTMLInputElement>("#banner-title");
    expect(input?.value).toBe("春季活动");

    act(() => {
      if (!input) return;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, "夏季活动");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(onValueChange).toHaveBeenCalledWith("夏季活动");
    unmount();
  });
});

describe("ContentWindowFields", () => {
  it("两个输入框只回填被改动的字段", () => {
    const onValueChange = mock(() => {});
    const { container, unmount } = render(
      React.createElement(ContentWindowFields, {
        idPrefix: "banner-window",
        value: { startsAt: "2026-11-01T00:00", endsAt: "" },
        onValueChange,
        labels: { start: "开始", end: "结束", hint: "留空表示不限" },
      }),
    );

    const ends = container.ownerDocument.querySelector<HTMLInputElement>("#banner-window-ends");
    expect(ends?.value).toBe("");
    act(() => {
      if (!ends) return;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(ends, "2026-12-01T00:00");
      ends.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(onValueChange).toHaveBeenCalledWith({
      startsAt: "2026-11-01T00:00",
      endsAt: "2026-12-01T00:00",
    });
    expect(container.ownerDocument.body.textContent).toContain("留空表示不限");
    unmount();
  });
});

describe("ContentActiveField", () => {
  it("勾选框状态变化回调布尔值", () => {
    const onCheckedChange = mock(() => {});
    const { container, unmount } = render(
      React.createElement(ContentActiveField, {
        label: "启用",
        checked: false,
        onCheckedChange,
      }),
    );

    const checkbox = container.ownerDocument.querySelector<HTMLElement>("[role='checkbox']");
    expect(checkbox?.getAttribute("aria-checked")).toBe("false");
    act(() => {
      checkbox?.click();
    });
    expect(onCheckedChange).toHaveBeenCalledWith(true);
    unmount();
  });
});

describe("useContentFormSave", () => {
  it("执行任务期间置 saving，结束后复位（异常同样复位）", async () => {
    const states: boolean[] = [];
    function Probe() {
      const { saving, save } = useContentFormSave();
      states.push(saving);
      React.useEffect(() => {
        void (async () => {
          try {
            await save(async () => {
              throw new Error("boom");
            });
          } catch {
            // 期望抛错：saving 复位由 hook 保证
          }
        })();
      }, [save]);
      return null;
    }
    const { unmount } = render(React.createElement(Probe));
    await act(async () => {
      await Promise.resolve();
    });
    expect(states).toContain(true);
    expect(states.at(-1)).toBe(false);
    unmount();
  });
});
