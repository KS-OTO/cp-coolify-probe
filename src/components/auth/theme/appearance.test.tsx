/// <reference lib="dom" />

/**
 * Appearance 卡片测试（官方 theme 插件 accountCards 槽位组件）。
 *
 * - 渲染标题 + 三个主题 RadioGroupItem（System/Light/Dark + 预览）
 * - 受控 value 反映当前主题
 * - A-82：radio id 经 useId 前缀——同页双实例 id 唯一，label[for] 与 radio 关联不串
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("@better-auth-ui/react", () => ({
  useAuthPlugin: () => ({
    useTheme: () => ({ theme: "light", setTheme: mockSetTheme, themes: ["system", "light", "dark"] }),
    localization: { appearance: "Appearance", theme: "Theme", system: "System", light: "Light", dark: "Dark" },
  }),
  ThemePreviewSystem: () => null,
  ThemePreviewLight: () => null,
  ThemePreviewDark: () => null,
}));

const mockSetTheme = mock(() => {});

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import { Appearance } from "./appearance";
try {
  GlobalRegistrator.register({ url: "http://localhost/" });
} catch {
  /* 已注册 */
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// react-dom/client 必须在 happy-dom 全局注册后加载（模块加载时检测
// "oninput" in document，先于注册加载会让 onChange 输入事件失效）
const { createRoot } = await import("react-dom/client");

import React, { act } from "react";

beforeEach(() => {
  document.body.innerHTML = "";
  mockSetTheme.mockReset();
});

describe("Appearance", () => {
  it("渲染标题与三个主题选项（radio）", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(React.createElement(Appearance));
    });
    expect(container.textContent).toContain("Appearance");
    const radios = container.querySelectorAll('[role="radio"]');
    expect(radios.length).toBe(3);
    act(() => {
      root.unmount();
    });
    document.body.removeChild(container);
  });

  it("受控 value 高亮当前主题（light 选中）", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(React.createElement(Appearance));
    });
    const checked = container.querySelector('[role="radio"][aria-checked="true"]');
    expect(checked).not.toBeNull();
    // 文本在关联 label 中（RadioGroupItem 与 Label 分离）
    expect(container.textContent).toContain("Light");
    act(() => {
      root.unmount();
    });
    document.body.removeChild(container);
  });

  it("同页双实例：radio id 唯一（useId 前缀）且 label[for] 指向本实例 radio", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(React.createElement("div", null, React.createElement(Appearance), React.createElement(Appearance)));
    });

    const radios = [...container.querySelectorAll('[role="radio"]')];
    expect(radios).toHaveLength(6);
    const ids = radios.map((node) => node.id);
    // 无重复 id；且非上游裸值（system/light/dark），带 useId 前缀
    expect(new Set(ids).size).toBe(6);
    expect(ids.every((id) => !["system", "light", "dark"].includes(id))).toBe(true);
    const labels = [...container.querySelectorAll("label[for]")];
    for (const label of labels) {
      const target = label.getAttribute("for");
      expect(target).not.toBeNull();
      expect(radios.some((radio) => radio.id === target)).toBe(true);
      // label 与 radio 同实例（RadioGroupItem 紧邻 FieldLabel）
      expect(container.querySelectorAll(`label[for="${target}"]`)).toHaveLength(1);
    }

    act(() => {
      root.unmount();
    });
    document.body.removeChild(container);
  });
});
