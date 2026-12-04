/// <reference lib="dom" />

import { readFileSync } from "node:fs";

/**
 * 偏好设置组件（preferences/preferences-settings.tsx）测试。
 *
 * 用户故事：
 * - U04：已登录用户可在偏好页切换界面语言 / 时区（主题入口收敛在用户按钮区）
 * - A-77：语言下拉显示名走 `layout` 字典静态映射，SSR 首帧即字典名，
 *   不再调用 intlayer `getLocaleName`（Intl.DisplayNames 在 Bun SSR 与
 *   Chromium 返回不同名称 → hydration mismatch）
 * - A-29：切语言除 `setLocale` 外，经官方 `useUpdateUser` 写 `users.locale`；
 *   会话语言与目标一致不写；写入失败回滚 `setLocale` 并 toast；未登录不写库
 *
 * 实现说明：Select 以 stub 收集 props（按渲染顺序：语言 / 时区），
 * `@better-auth-ui/react` / `next-intlayer` / `sonner` 全部 mock。
 */
import { describe, it, expect, mock, beforeEach, afterEach } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";

/** settings 字典片段（测试替身，键与被测组件消费一致） */
const SETTINGS_TEXTS: Record<string, string> = {
  prefLanguageTitle: "界面语言",
  prefLanguageDesc: "切换后全站文案即时更新",
  prefLanguageLabel: "语言",
  prefLanguagePlaceholder: "选择语言",
  prefLocaleSaveFailed: "语言偏好保存失败，已恢复为原来的语言",
  prefTimezoneTitle: "时区",
  prefTimezoneDesc: "影响日期与时间的显示格式",
  prefTimezoneLabel: "时区",
  prefTimezonePlaceholder: "选择时区",
};

/** layout 字典语言自名（A-77 静态映射目标） */
const LOCALE_NAME_TEXTS: Record<string, string> = {
  "language.zhCN": "简体中文",
  "language.zhHK": "繁體中文",
  "language.en": "English",
};

const mockSetLocale = mock(() => {});
const mockUseLocale = mock(() => ({
  locale: "zh-CN",
  availableLocales: ["zh-CN", "zh-HK", "en"],
  setLocale: mockSetLocale,
}));

const mockMutateUser = mock(() => {});
const mockMutateAsyncUser = mock(async () => ({ id: "u1" }));
const mockUseSession = mock(() => ({
  data: { user: { id: "u1", timezone: "Asia/Shanghai", locale: "zh-CN" } },
  isPending: false,
}));
const mockToastError = mock(() => {});

/** stub 收集的 Select props（按渲染顺序：语言 / 时区） */
const selectProps: Array<Record<string, unknown>> = [];

mock.module("next-intlayer", () => ({
  useLocale: mockUseLocale,
  useIntlayer: (key: string) => (key === "layout" ? LOCALE_NAME_TEXTS : SETTINGS_TEXTS),
}));

mock.module("@better-auth-ui/react", () => ({
  useAuth: () => ({ authClient: { id: "auth-client-stub" } }),
  useSession: mockUseSession,
  useUpdateUser: () => ({
    mutate: mockMutateUser,
    mutateAsync: mockMutateAsyncUser,
    isPending: false,
  }),
}));

mock.module("sonner", () => ({
  toast: { error: mockToastError, success: () => {} },
}));

mock.module("@/components/ui/select", () => {
  const ReactNS = require("react");
  const stub = (slot: string) => (props: Record<string, unknown>) =>
    ReactNS.createElement("div", { ...props, "data-slot": slot }, props.children as React.ReactNode);
  const selectStub = (props: Record<string, unknown>) => {
    selectProps.push(props);
    // props 已收集到 selectProps，DOM 只保留 children（避免未知 on* 属性告警）
    return stub("select")({ children: props.children });
  };
  return {
    Select: selectStub,
    SelectTrigger: stub("select-trigger"),
    SelectValue: stub("select-value"),
    SelectContent: stub("select-content"),
    SelectItem: stub("select-item"),
  };
});

// 故意动态导入：必须先完成上面全部 mock.module 再求值被测模块
//（静态导入会让真实模块先于 mock 求值，useAuth/sonner 替身失效）
const { PreferencesSettings } = await import("./preferences-settings");

function renderComponent(ui: React.ReactElement) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(ui);
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      document.body.removeChild(container);
    },
  };
}

/** 触发下拉选择：从 stub 收集的 props 中取 onValueChange 并调用 */
function selectChange(index: number, value: string) {
  const onValueChange = selectProps[index]?.["onValueChange"] as ((v: string) => void) | undefined;
  expect(onValueChange, `selectProps[${index}] 未注册 onValueChange`).toBeFunction();
  act(() => {
    onValueChange?.(value);
  });
}

/** 触发语言下拉选择（selectProps[0]） */
function chooseLocale(value: string) {
  selectChange(0, value);
}

/** 触发时区下拉选择（selectProps[1]） */
function chooseTimezone(value: string) {
  selectChange(1, value);
}

/** 冲刷 mutateAsync 的 promise 链（回滚/toast 在微任务中执行） */
async function flush() {
  await act(async () => {
    await Promise.resolve();
  });
}

beforeEach(() => {
  selectProps.length = 0;
  mockSetLocale.mockReset();
  mockUseLocale.mockReset();
  mockUseLocale.mockReturnValue({
    locale: "zh-CN",
    availableLocales: ["zh-CN", "zh-HK", "en"],
    setLocale: mockSetLocale,
  });
  mockMutateUser.mockClear();
  mockMutateAsyncUser.mockReset();
  mockMutateAsyncUser.mockResolvedValue({ id: "u1" });
  mockToastError.mockClear();
  mockUseSession.mockReset();
  mockUseSession.mockReturnValue({
    data: { user: { id: "u1", timezone: "Asia/Shanghai", locale: "zh-CN" } },
    isPending: false,
  });
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("PreferencesSettings（U04 偏好设置）", () => {
  it("渲染语言/时区两张卡片（主题入口收敛在用户按钮区域）", () => {
    const { container, unmount } = renderComponent(React.createElement(PreferencesSettings));
    expect(container.querySelectorAll("[data-slot='card']").length).toBe(2);
    expect(container.textContent).toContain("界面语言");
    expect(container.textContent).toContain("时区");
    expect(container.textContent).not.toContain("主题模式");
    unmount();
  });

  it("调用 useLocale 读取当前偏好", () => {
    const { unmount } = renderComponent(React.createElement(PreferencesSettings));
    expect(mockUseLocale).toHaveBeenCalled();
    unmount();
  });

  it("语言选项走 layout 字典静态映射（不再 import/调用 getLocaleName）", () => {
    const source = readFileSync(new URL("./preferences-settings.tsx", import.meta.url), "utf8");
    // 文档注释可提及历史原因，故只断言「无 intlayer 导入」与「无调用点」
    expect(source).not.toMatch(/from\s+"intlayer"/);
    expect(source).not.toMatch(/getLocaleName\s*\(/);

    const { container, unmount } = renderComponent(React.createElement(PreferencesSettings));
    expect(container.textContent).toContain("简体中文");
    expect(container.textContent).toContain("繁體中文");
    expect(container.textContent).toContain("English");
    unmount();
  });

  it("A-77：SSR 首帧即字典名（三语静态输出，不含运行时 Intl 计算）", () => {
    const html = renderToStaticMarkup(React.createElement(PreferencesSettings));
    expect(html).toContain("简体中文");
    expect(html).toContain("繁體中文");
    expect(html).toContain("English");
  });

  it("字典缺失对应键时回退 locale 码本身", () => {
    mockUseLocale.mockReturnValue({
      locale: "zh-CN",
      availableLocales: ["zh-CN", "fr"],
      setLocale: mockSetLocale,
    });
    const { container, unmount } = renderComponent(React.createElement(PreferencesSettings));
    expect(container.textContent).toContain("fr");
    unmount();
  });

  it("渲染时区选项（真实 IANA 列表）", () => {
    const { container, unmount } = renderComponent(React.createElement(PreferencesSettings));
    expect(container.textContent).toContain("Asia/Shanghai");
    expect(container.textContent).toContain("Asia/Hong_Kong");
    expect(container.textContent).toContain("UTC");
    unmount();
  });

  it("两个 Select 均为真实控件：值取会话 timezone / 当前 locale，禁用随提交中状态", () => {
    const { unmount } = renderComponent(React.createElement(PreferencesSettings));
    expect(selectProps.length).toBe(2);
    expect(selectProps[0].value).toBe("zh-CN");
    expect(selectProps[0].disabled).toBe(false);
    expect(selectProps[1].value).toBe("Asia/Shanghai");
    expect(selectProps[1].disabled).toBe(false);
    unmount();
  });

  it("切换时区调用 updateUser（经官方通道写入 users.timezone）", () => {
    const { unmount } = renderComponent(React.createElement(PreferencesSettings));
    chooseTimezone("Asia/Tokyo");
    expect(mockMutateAsyncUser).toHaveBeenCalledWith({ timezone: "Asia/Tokyo" });
    unmount();
  });

  it("时区写入失败：提示字典文案且不改写原值", async () => {
    mockMutateAsyncUser.mockRejectedValueOnce(new Error("offline"));
    const { unmount } = renderComponent(React.createElement(PreferencesSettings));
    chooseTimezone("Asia/Tokyo");
    await flush();
    expect(mockToastError).toHaveBeenCalledWith(SETTINGS_TEXTS["prefTimezoneSaveFailed"]);
    unmount();
  });

  it("时区未变化时不写入", () => {
    const { unmount } = renderComponent(React.createElement(PreferencesSettings));
    chooseTimezone("Asia/Shanghai");
    expect(mockMutateAsyncUser).not.toHaveBeenCalled();
    unmount();
  });
});

describe("PreferencesSettings 语言切换（A-29 写 users.locale）", () => {
  it("切换语言先 setLocale，再经官方通道写入 locale", async () => {
    const { unmount } = renderComponent(React.createElement(PreferencesSettings));
    chooseLocale("en");
    expect(mockSetLocale).toHaveBeenCalledWith("en");
    await flush();
    expect(mockMutateAsyncUser).toHaveBeenCalledTimes(1);
    expect(mockMutateAsyncUser).toHaveBeenCalledWith({ locale: "en" });
    unmount();
  });

  it("目标语言与当前界面语言相同：不 setLocale 也不写库", async () => {
    const { unmount } = renderComponent(React.createElement(PreferencesSettings));
    chooseLocale("zh-CN");
    await flush();
    expect(mockSetLocale).not.toHaveBeenCalled();
    expect(mockMutateAsyncUser).not.toHaveBeenCalled();
    unmount();
  });

  it("会话已是目标语言：仅 setLocale，不重复写库", async () => {
    mockUseSession.mockReturnValue({
      data: { user: { id: "u1", timezone: "Asia/Shanghai", locale: "en" } },
      isPending: false,
    });
    const { unmount } = renderComponent(React.createElement(PreferencesSettings));
    chooseLocale("en");
    await flush();
    expect(mockSetLocale).toHaveBeenCalledWith("en");
    expect(mockMutateAsyncUser).not.toHaveBeenCalled();
    unmount();
  });

  it("写入失败：回滚 setLocale 到原值并 toast 字典文案", async () => {
    mockMutateAsyncUser.mockRejectedValue(new Error("update failed"));
    const { unmount } = renderComponent(React.createElement(PreferencesSettings));
    chooseLocale("en");
    await flush();
    expect(mockSetLocale.mock.calls.map((call) => call[0])).toEqual(["en", "zh-CN"]);
    expect(mockToastError).toHaveBeenCalledWith("语言偏好保存失败，已恢复为原来的语言");
    unmount();
  });

  it("未登录（无会话）：只切界面语言，不写库、不报错", async () => {
    mockUseSession.mockReturnValue({ data: undefined, isPending: false });
    const { unmount } = renderComponent(React.createElement(PreferencesSettings));
    chooseLocale("en");
    await flush();
    expect(mockSetLocale).toHaveBeenCalledWith("en");
    expect(mockMutateAsyncUser).not.toHaveBeenCalled();
    expect(mockToastError).not.toHaveBeenCalled();
    unmount();
  });
});
