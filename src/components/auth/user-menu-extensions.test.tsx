/// <reference lib="dom" />

/**
 * user-menu-extensions 测试。
 *
 * 用户故事：已登录用户打开用户菜单，看到「切换语言」子菜单——
 * 当前语言带勾选标记，点击其他语言经 useTransition 切换（切换期间显示加载态
 * 并防重复点击）；未知语言回退显示 locale 码，缺失字典 key 回退显示 locale 码。
 *
 * 行为契约：
 * - LanguageSubMenuItem：触发项文案 / 三语选项 / 当前语言勾选 / setLocale 回调
 * - buildUserMenuExtensions：返回可注入官方 UserButton links 的 ReactElement[]
 *
 * Radix 先例（见 ui/dropdown-menu.test.tsx、user-button.test.tsx）：happy-dom 下
 * 子菜单展开行为由 radix-ui 负责，这里用轻量 stub 让 SubContent 恒常渲染，
 * 直接驱动 onClick / 观察 isPending 渲染分支。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register({ url: "http://localhost/" });
} catch {
  /* 已注册（--isolate 独立运行时由此自注册 DOM） */
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// react-dom/client 必须在 happy-dom 全局注册后加载（模块加载时检测
// "oninput" in document，先于注册加载会让 onChange 输入事件失效）
const { createRoot } = await import("react-dom/client");

import React, { act } from "react";

/** setLocale 替身（断言语言切换回调） */
const mockSetLocale = mock(() => {});

/** useLocale 状态（用例逐条改写：语言子集 / 未知 locale） */
const localeState: { locale: string; availableLocales: string[] } = {
  locale: "zh-CN",
  availableLocales: ["zh-CN", "zh-HK", "en"],
};

/** layout 字典（用例逐条改写：缺失 key 回退） */
const layoutDict: Record<string, string> = {
  "layout.language.switch": "切换语言",
  "language.zhCN": "简体中文",
  "language.zhHK": "繁體中文",
  "language.en": "English",
};

mock.module("next-intlayer", () => ({
  useLocale: () => ({
    locale: localeState.locale,
    availableLocales: localeState.availableLocales,
    setLocale: mockSetLocale,
  }),
  useIntlayer: () => layoutDict,
}));

// 轻量 stub：Sub/SubContent 恒常渲染（Radix 子菜单展开行为由 ui/dropdown-menu.test.tsx 负责）
mock.module("@/components/ui/dropdown-menu", () => {
  const slot = (name: string, ...children: React.ReactNode[]) =>
    React.createElement("div", { "data-slot": name }, ...children);
  return {
    DropdownMenuSub: ({ children }: { children: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
    DropdownMenuSubTrigger: ({ children, disabled }: { children: React.ReactNode; disabled?: boolean }) =>
      React.createElement("button", { type: "button", "data-slot": "dropdown-menu-sub-trigger", disabled }, children),
    DropdownMenuSubContent: ({ children }: { children: React.ReactNode }) =>
      slot("dropdown-menu-sub-content", children),
    DropdownMenuItem: ({
      children,
      onClick,
      disabled,
    }: {
      children: React.ReactNode;
      onClick?: () => void;
      disabled?: boolean;
    }) =>
      React.createElement("button", { type: "button", "data-slot": "dropdown-menu-item", onClick, disabled }, children),
  };
});

// mock.module 必须先于被测模块加载（ESM 静态导入会被提升，故动态导入）
const { LanguageSubMenuItem, buildUserMenuExtensions } = await import("./user-menu-extensions");
/** 让出事件循环（异步 act 内捕获 useTransition 过渡中间态） */
function delay(ms: number): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, ms);
  return promise;
}

function renderItem() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(LanguageSubMenuItem));
  });
  const items = () => Array.from(container.querySelectorAll<HTMLButtonElement>('[data-slot="dropdown-menu-item"]'));
  return {
    container,
    items,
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
  mockSetLocale.mockReset();
  localeState.locale = "zh-CN";
  localeState.availableLocales = ["zh-CN", "zh-HK", "en"];
  Object.keys(layoutDict).forEach((key) => {
    delete layoutDict[key];
  });
  layoutDict["layout.language.switch"] = "切换语言";
  layoutDict["language.zhCN"] = "简体中文";
  layoutDict["language.zhHK"] = "繁體中文";
  layoutDict["language.en"] = "English";
});

describe("LanguageSubMenuItem（用户菜单语言子项）", () => {
  it("渲染语言切换触发项与三语选项，当前语言带勾选标记", () => {
    const { container, items, unmount } = renderItem();
    expect(container.textContent).toContain("切换语言");
    expect(items().map((item) => item.textContent)).toEqual(["简体中文", "繁體中文", "English"]);
    // 当前语言（zh-CN）渲染 Check 勾选图标，其他语言不渲染
    const checkIcons = container.querySelectorAll("svg.lucide-check");
    expect(checkIcons).toHaveLength(1);
    expect(items()[0]?.querySelector("svg.lucide-check")).not.toBeNull();
    unmount();
  });

  it("点击语言选项 → startTransition 包装的 setLocale 收到目标 locale", () => {
    const { items, unmount } = renderItem();
    const english = items().find((item) => item.textContent === "English");
    expect(english).not.toBeNull();
    act(() => {
      english?.click();
    });
    expect(mockSetLocale).toHaveBeenCalledTimes(1);
    expect(mockSetLocale).toHaveBeenCalledWith("en");
    unmount();
  });

  it("切换进行中（isPending）触发项渲染加载图标且选项禁用", async () => {
    const { container, items, unmount } = renderItem();
    const english = items().find((item) => item.textContent === "English");
    // 异步 act 内捕获过渡中间态：isPending=true 渲染 Loader2（animate-spin）并禁用选项
    await act(async () => {
      english?.click();
      await delay(0);
      expect(container.querySelector('svg[class*="animate-spin"]')).not.toBeNull();
      expect(items().every((item) => item.disabled)).toBe(true);
    });
    // 过渡结束后加载图标消失（回退 Languages 图标）
    expect(container.querySelector("svg.animate-spin")).toBeNull();
    unmount();
  });

  it("未知 locale（无自名映射）回退显示 locale 码", () => {
    localeState.availableLocales = ["zh-CN", "fr"];
    const { items, unmount } = renderItem();
    expect(items().map((item) => item.textContent)).toEqual(["简体中文", "fr"]);
    unmount();
  });

  it("字典缺失语言名 key 时回退显示 locale 码（?? 兜底）", () => {
    delete layoutDict["language.en"];
    const { items, unmount } = renderItem();
    expect(items()[2]?.textContent).toBe("en");
    unmount();
  });
});

describe("buildUserMenuExtensions（官方 links 注入物）", () => {
  it("返回以 LanguageSubMenuItem 为唯一元素的 ReactElement 数组", () => {
    const extensions = buildUserMenuExtensions();
    expect(Array.isArray(extensions)).toBe(true);
    expect(extensions).toHaveLength(1);
    expect(extensions[0].key).toBe("language-switcher");
    expect(extensions[0].type).toBe(LanguageSubMenuItem);
  });
});
