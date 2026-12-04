/// <reference lib="dom" />

/**
 * theme-toggle-item 测试（官方 theme 插件槽位组件，A-82 改造后）。
 *
 * 用户故事：已登录用户打开用户菜单，用鼠标或键盘在 System/Light/Dark 三个
 * **menuitemradio** 项之间以方向键导航（RadioGroup 原生 roving focus），
 * Enter/点击即切换主题且菜单保持打开（连续切换不被关闭事件打断）。
 *
 * 历史背景（缺陷 A-82）：旧实现把 Tabs/TabsTrigger（tablist 语义）嵌进单个
 * DropdownMenuItem（menuitem 语义），菜单与标签页焦点模型混用，方向键可达性
 * 依赖手工焦点委派补丁；现改为官方 DropdownMenuRadioGroup + RadioItem
 * （menuitemradio 原生进入菜单 roving focus 组），删除全部手工补丁。
 *
 * 行为契约：
 * - 非交互 DropdownMenuLabel 呈现「主题」文案 + PaletteIcon（保留 i18n）
 * - 仅渲染配置启用的主题子集；每项带本地化文案与选中态（aria-checked /
 *   data-state="checked"）
 * - theme 未配置 → 无选中项但可点击回写；themes 未配置 → 只有标签不抛错
 * - 点击/Enter 主题项 → setTheme(value)，且 onSelect 阻止默认使菜单不收起
 * - 方向键（上下）在主题项与相邻菜单项间移动焦点（Radix 原生 roving）
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register({ url: "http://localhost/" });
} catch {
  /* 已注册 */
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// react-dom/client 必须在 happy-dom 全局注册后加载（模块加载时检测
// "oninput" in document，先于注册加载会让 onChange 输入事件失效）
const { createRoot } = await import("react-dom/client");

// Radix popper 定位依赖 ResizeObserver（happy-dom 未内置；缺失时菜单内容不渲染）
globalThis.ResizeObserver ??= class {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
} as unknown as typeof ResizeObserver;
globalThis.matchMedia ??= (q: string) =>
  ({
    matches: false,
    media: q,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }) as MediaQueryList;

import React, { act } from "react";

/** setTheme 替身（用例断言主题回写） */
const setThemeMock = mock(() => {});

/** onOpenChange 替身（断言选择主题不触发菜单收起） */
const onOpenChangeMock = mock(() => {});

/** 主题插件返回的上下文（用例逐条改写：主题子集 / 当前主题缺失） */
const themeState: { theme?: string; themes?: string[] } = {
  theme: "light",
  themes: ["system", "light", "dark"],
};

mock.module("@better-auth-ui/react", () => ({
  useAuthPlugin: () => ({
    useTheme: () => ({
      theme: themeState.theme,
      setTheme: setThemeMock,
      themes: themeState.themes,
    }),
    localization: { theme: "Theme", system: "System", light: "Light", dark: "Dark" },
  }),
}));

mock.module("@/lib/auth/theme-plugin", () => ({ themePlugin: {} }));

// mock.module 必须先于被测模块加载：这里动态导入 dropdown-menu 与被测组件
const { DropdownMenu, DropdownMenuContent, DropdownMenuItem } = await import("@/components/ui/dropdown-menu");

const { ThemeToggleItem } = await import("./theme-toggle-item");

/** 渲染「主题组 + 相邻菜单项」的下拉菜单（Portal 挂载 body） */
function renderMenu(withSibling = true) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      React.createElement(
        DropdownMenu,
        { open: true, onOpenChange: onOpenChangeMock },
        React.createElement(
          DropdownMenuContent,
          null,
          React.createElement(ThemeToggleItem),
          withSibling ? React.createElement(DropdownMenuItem, null, "相邻项") : null,
        ),
      ),
    );
  });
  const radios = () =>
    Array.from(document.body.querySelectorAll<HTMLElement>('[data-slot="dropdown-menu-radio-item"]'));
  const press = (key: string, target: HTMLElement) => {
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    act(() => {
      target.dispatchEvent(event);
    });
    return event;
  };
  return {
    radios,
    /** 点击主题项（Radix 菜单以 click 派发 ITEM_SELECT） */
    click: (target: HTMLElement) => {
      act(() => {
        target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      });
    },
    /** 让出宏任务（Radix roving focus 经 setTimeout 移焦） */
    flush: () => {
      const { promise, resolve } = Promise.withResolvers<void>();
      setTimeout(resolve, 0);
      return act(async () => promise);
    },
    press,
    unmount: () => {
      act(() => {
        root.unmount();
      });
      document.body.removeChild(container);
    },
  };
}

beforeEach(() => {
  document.body.innerHTML = "";
  themeState.theme = "light";
  themeState.themes = ["system", "light", "dark"];
  setThemeMock.mockReset();
  onOpenChangeMock.mockReset();
});

describe("ThemeToggleItem（menuitemradio 版）", () => {
  it("渲染「主题」标签与三个 menuitemradio（不再有 tablist 混入）", () => {
    const menu = renderMenu();

    expect(document.body.textContent).toContain("Theme");
    // A-82 语义修复：menu 内不得残留 role=tab/tablist
    expect(document.body.querySelector('[role="tablist"]')).toBeNull();
    expect(document.body.querySelector('[role="tab"]')).toBeNull();
    const texts = menu.radios().map((node) => node.textContent?.trim());
    expect(texts).toEqual(["System", "Light", "Dark"]);
    // 角色与可访问语义
    expect(menu.radios().every((node) => node.getAttribute("role") === "menuitemradio")).toBe(true);

    menu.unmount();
  });

  it("当前主题项 aria-checked=true / data-state=checked，其余 unchecked", () => {
    const menu = renderMenu();

    const [system, light, dark] = menu.radios();
    expect(light?.getAttribute("aria-checked")).toBe("true");
    expect(light?.getAttribute("data-state")).toBe("checked");
    expect(system?.getAttribute("aria-checked")).toBe("false");
    expect(dark?.getAttribute("data-state")).toBe("unchecked");

    menu.unmount();
  });

  it("仅渲染配置启用的主题子集（未启用主题不出现在菜单）", () => {
    themeState.themes = ["light", "dark"];
    const menu = renderMenu();

    expect(menu.radios().map((node) => node.textContent?.trim())).toEqual(["Light", "Dark"]);

    menu.unmount();
  });

  it("themes 未配置时仅渲染标签（无主题项）且不抛错", () => {
    themeState.themes = undefined;
    const menu = renderMenu();

    expect(menu.radios()).toHaveLength(0);
    expect(document.body.textContent).toContain("Theme");

    menu.unmount();
  });

  it("theme 未配置（undefined）→ 无选中项，点击仍回写 setTheme", () => {
    themeState.theme = undefined;
    const menu = renderMenu();

    expect(menu.radios().every((node) => node.getAttribute("aria-checked") === "false")).toBe(true);
    const dark = menu.radios().find((node) => node.textContent?.includes("Dark")) as HTMLElement;
    menu.click(dark);
    expect(setThemeMock).toHaveBeenCalledWith("dark");

    menu.unmount();
  });

  it("点击主题项回写 setTheme 且菜单保持打开（onOpenChange 不被调用）", () => {
    const menu = renderMenu();

    const dark = menu.radios().find((node) => node.textContent?.includes("Dark")) as HTMLElement;
    menu.click(dark);

    expect(setThemeMock).toHaveBeenCalledWith("dark");
    expect(onOpenChangeMock).not.toHaveBeenCalled();

    menu.unmount();
  });

  it("Enter 键选中主题项 → 回写 setTheme 且菜单保持打开", () => {
    const menu = renderMenu();

    const system = menu.radios()[0] as HTMLElement;
    menu.press("Enter", system);

    expect(setThemeMock).toHaveBeenCalledWith("system");
    expect(onOpenChangeMock).not.toHaveBeenCalled();

    menu.unmount();
  });

  it("方向键在主题项间移动焦点（原生 roving focus：ArrowDown light→dark）", async () => {
    const menu = renderMenu();

    const light = menu.radios()[1] as HTMLElement;
    act(() => {
      light.focus();
    });
    const event = menu.press("ArrowDown", light);
    await menu.flush();

    expect(event.defaultPrevented).toBe(true);
    expect(menu.radios()[2] === document.activeElement).toBe(true);

    menu.unmount();
  });

  it("最后一个主题项 ArrowDown → 焦点逃逸到相邻菜单项；ArrowUp 返回", async () => {
    const menu = renderMenu();

    const dark = menu.radios()[2] as HTMLElement;
    act(() => {
      dark.focus();
    });
    menu.press("ArrowDown", dark);
    await menu.flush();
    const sibling = document.body.querySelector<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])');
    expect(sibling?.textContent).toContain("相邻项");
    expect(sibling === document.activeElement).toBe(true);

    menu.press("ArrowUp", sibling as HTMLElement);
    await menu.flush();
    expect(document.activeElement === dark).toBe(true);

    menu.unmount();
  });

  it("非方向键不改变焦点（焦点留在当前主题项）", () => {
    const menu = renderMenu();

    const light = menu.radios()[1] as HTMLElement;
    act(() => {
      light.focus();
    });
    const event = menu.press("F5", light);

    expect(event.defaultPrevented).toBe(false);
    expect(document.activeElement === light).toBe(true);

    menu.unmount();
  });
});
