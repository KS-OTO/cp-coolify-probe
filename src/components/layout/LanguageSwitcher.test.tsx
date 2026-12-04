/// <reference lib="dom" />
import { describe, it, expect, mock, afterEach, beforeEach } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register({ url: "http://localhost/" });
} catch {
  /* ok */
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// react-dom/client 必须在 happy-dom 全局注册后加载（模块加载时检测
// "oninput" in document，先于注册加载会让 onChange 输入事件失效）
const { createRoot } = await import("react-dom/client");
import React, { act } from "react";

/** 让出事件循环（异步 act 内捕获 useTransition 过渡中间态） */
function delay(ms: number): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, ms);
  return promise;
}

afterEach(() => {
  document.body.innerHTML = "";
  localeState.locale = "zh-CN";
  localeState.availableLocales = ["zh-CN", "zh-HK", "en"];
});

const mockSetLocale = mock(() => {});

/** useLocale 状态（用例逐条改写：当前语言 / 语言子集） */
const localeState: { locale: string; availableLocales: string[] } = {
  locale: "zh-CN",
  availableLocales: ["zh-CN", "zh-HK", "en"],
};

/**
 * intlayer 节点双形态：既是字符串（直接取值展示），又带 `.value`（组件读法）。
 * 与 `SidebarLayout.test.tsx` 的 n(v) 约定一致。
 */
const n = (v: string) => Object.assign(new String(v), { value: v }) as unknown as IntlayerNode;

/** intlayer 双形态节点类型：字符串读法 + `.value` 取值 */
type IntlayerNode = { value: string } & string;

/** layout 字典（用例逐条改写：缺失语言名 key 回退 locale 码） */
const layoutDict: Record<string, IntlayerNode> = {
  "language.zhCN": n("简体中文"),
  "layout.language.switch": n("切换语言"),
  "language.zhHK": n("繁體中文"),
  "language.en": n("English"),
};

// next-intlayer：useLocale + useIntlayer 双桩。整模块 mock 必须显式列出组件读取的
// 全部导出——缺 useIntlayer 时，全量套件下其他测试文件注册的同名 mock 会生效，
// 组件读 layout["layout.language.switch"].value 直接 TypeError（跨文件注册表污染）
mock.module("next-intlayer", () => ({
  useLocale: () => ({
    locale: localeState.locale,
    availableLocales: localeState.availableLocales,
    pathWithoutLocale: "/admin/users",
    setLocale: mockSetLocale,
  }),
  useIntlayer: () => layoutDict,
}));

// 轻量 stub：菜单内容恒常渲染（Radix 展开行为由 ui/dropdown-menu.test.tsx 负责），
// 这里直接驱动 onClick / 观察 isPending 渲染分支
mock.module("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: { children: React.ReactNode }) => React.createElement(React.Fragment, null, children),
  DropdownMenuTrigger: ({ children }: { children: React.ReactNode }) =>
    React.createElement(React.Fragment, null, children),
  DropdownMenuContent: ({ children }: { children: React.ReactNode }) =>
    React.createElement("div", { "data-slot": "dropdown-menu-content" }, children),
  DropdownMenuItem: ({
    children,
    onClick,
    disabled,
    className,
  }: {
    children: React.ReactNode;
    onClick?: () => void;
    disabled?: boolean;
    className?: string;
  }) =>
    React.createElement(
      "button",
      {
        type: "button",
        "data-slot": "dropdown-menu-item",
        onClick,
        disabled,
        ...(className !== undefined ? { "data-accent": String(className.includes("bg-accent")) } : {}),
      },
      children,
    ),
}));

// mock.module 必须先于被测模块加载（ESM 静态导入会被提升，故动态导入）
const { default: LanguageSwitcher } = await import("./LanguageSwitcher");

function r(ui: React.ReactElement) {
  const c = document.createElement("div");
  document.body.appendChild(c);
  const root = createRoot(c);
  act(() => root.render(ui));
  return {
    c,
    items: () => Array.from(c.querySelectorAll<HTMLButtonElement>('[data-slot="dropdown-menu-item"]')),
    u: () => {
      act(() => root.unmount());
      document.body.removeChild(c);
    },
  };
}

beforeEach(() => {
  mockSetLocale.mockReset();
  Object.keys(layoutDict).forEach((key) => {
    delete layoutDict[key];
  });
  layoutDict["layout.language.switch"] = n("切换语言");
  layoutDict["language.zhCN"] = n("简体中文");
  layoutDict["language.zhHK"] = n("繁體中文");
  layoutDict["language.en"] = n("English");
});

describe("LanguageSwitcher", () => {
  it("应显示当前语言（简体中文）", () => {
    const { c, u } = r(React.createElement(LanguageSwitcher));
    expect(c.textContent).toContain("简体中文");
    u();
  });

  it("zh-HK 当前语言显示繁體中文", () => {
    localeState.locale = "zh-HK";
    const { c, u } = r(React.createElement(LanguageSwitcher));
    expect(c.textContent).toContain("繁體中文");
    u();
  });

  it("en 当前语言显示 English", () => {
    localeState.locale = "en";
    const { c, u } = r(React.createElement(LanguageSwitcher));
    expect(c.textContent).toContain("English");
    u();
  });

  it("应渲染语言切换按钮，菜单项含全部可用语言", () => {
    const { c, items, u } = r(React.createElement(LanguageSwitcher));
    expect(c.textContent).toContain("简体中文");
    // shadcn Button 渲染为 button 元素；菜单项列出全部可用语言
    expect(c.querySelector("button")).not.toBeNull();
    expect(items().map((item) => item.textContent)).toEqual(["简体中文", "繁體中文", "English"]);
    u();
  });

  it("点击语言项 → startTransition 包装的 setLocale 收到目标 locale", () => {
    const { items, u } = r(React.createElement(LanguageSwitcher));
    const english = items().find((item) => item.textContent === "English");
    expect(english).not.toBeNull();
    act(() => {
      english?.click();
    });
    expect(mockSetLocale).toHaveBeenCalledTimes(1);
    expect(mockSetLocale).toHaveBeenCalledWith("en");
    u();
  });

  it("切换进行中（isPending）按钮禁用并渲染加载图标，结束后恢复", async () => {
    const { c, items, u } = r(React.createElement(LanguageSwitcher));
    const english = items().find((item) => item.textContent === "English");
    // 异步 act 内捕获过渡中间态：isPending=true → Loader2（motion-safe:animate-spin）+ 按钮/选项禁用
    await act(async () => {
      english?.click();
      await delay(0);
      expect(c.querySelector('svg[class*="animate-spin"]')).not.toBeNull();
      expect(items().every((item) => item.disabled)).toBe(true);
    });
    // 过渡结束：加载图标消失，恢复 Languages 图标
    expect(c.querySelector('svg[class*="animate-spin"]')).toBeNull();
    u();
  });

  it("当前语言菜单项标记高亮（bg-accent）", () => {
    const { items, u } = r(React.createElement(LanguageSwitcher));
    const accents = items().map((item) => item.getAttribute("data-accent"));
    expect(accents).toEqual(["true", "false", "false"]);
    u();
  });

  it("未知 locale（无自名映射）按钮与菜单项回退显示 locale 码", () => {
    localeState.locale = "fr";
    localeState.availableLocales = ["fr"];
    const { c, items, u } = r(React.createElement(LanguageSwitcher));
    expect(c.textContent).toContain("fr");
    expect(items().map((item) => item.textContent)).toEqual(["fr"]);
    u();
  });

  it("字典缺失语言名 key 时回退显示 locale 码（?? 兜底）", () => {
    delete layoutDict["language.en"];
    localeState.locale = "en";
    const { c, u } = r(React.createElement(LanguageSwitcher));
    expect(c.textContent).toContain("en");
    u();
  });
});
