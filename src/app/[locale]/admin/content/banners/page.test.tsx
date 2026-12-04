/// <reference lib="dom" />

/**
 * 用户故事：US-01/02/03/04/05/18 —— Admin Banner 管理页（/admin/content/banners）。
 *
 * 作为运营者进入 Banner 管理页：
 * - US-01 列表：加载中显示骨架屏，随后展示缩略图 / 标题 / 运营位（字典名称 + 尺寸，
 *   字典缺失回落 code）/ 跳转（公告锚点 / 链接值 / `-`）/ 排序 / 派生状态标签 /
 *   展示时间窗（缺失端用 ∞ 表示）；空列表显示空态，查询失败显示错误态；
 * - US-02 下拉数据源：运营位、公告选项、系统角色（禁用角色带后缀标识）三个 Server Action 并行拉取，
 *   任一失败仅对应下拉保持为空；
 * - US-03 筛选：关键词回车触发查询（IME 组合期间不提交）、状态 / 渠道 / 运营位 Select 与重置，
 *   任一条件变更都回到第 1 页；
 * - US-04 启停：行内「启用 / 停用」按当前状态取反调用，成功提示并刷新列表，失败仅提示错误；
 * - US-05 删除：行内「删除」打开二次确认 Dialog（确认进行中按钮禁态），
 *   成功后关闭并刷新，失败保留弹窗并提示错误；
 * - US-18 新建 / 编辑：分别以 null / 行数据打开表单 Sheet，保存成功后刷新列表。
 *
 * 说明：ui/select 为 Radix 组件（Content 仅在 open 时渲染），沿用内容模块既有测试模式，
 * mock 为渲染 children 的 stub 并收集 props，以断言三个筛选 Select 的 onValueChange 接线。
 */
import { describe, it, expect, mock, beforeEach, afterEach } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
globalThis.matchMedia ??= (query: string) =>
  ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }) as MediaQueryList;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

import type { BannerItem, PlacementOption } from "./banner-form-sheet";

afterEach(() => {
  document.body.innerHTML = "";
});

/** 真实字典（三语源）——避免手写文案与字典漂移 */
const dictModule = require("./page.content") as {
  default: { content: { translation: Record<string, Record<string, string>> } };
};
const adminPagesModule = require("@/app/[locale]/admin/admin-pages.content") as {
  default: { content: { translation: Record<string, Record<string, string>> } };
};
const placementsModule = require("@/app/[locale]/admin/content/placements.content") as {
  default: { content: { translation: Record<string, Record<string, string>> } };
};
const contentDict = dictModule.default.content.translation["zh-CN"];
const adminPagesDict = adminPagesModule.default.content.translation["zh-CN"];
const placementsDict = placementsModule.default.content.translation["zh-CN"];

/** intlayer 字典节点双形态：String 子类 + .value（页面按 .value 取运营位名称） */
function node(value: string) {
  return Object.assign(new String(value), { value });
}
const placementNodes = Object.fromEntries(Object.entries(placementsDict).map(([key, value]) => [key, node(value)]));

/** stub 收集的 Select props（本页 3 个：状态 / 渠道 / 运营位） */
const selectProps: Array<Record<string, unknown>> = [];
/** stub 收集的表单 Sheet props */
const sheetProps: Array<Record<string, unknown>> = [];

const mockList = mock(async () => ({ ok: true, data: { items: [], total: 0 } }) as never);
const mockPlacements = mock(async () => ({ ok: true, data: [] }) as never);
const mockAnnouncementOptions = mock(async () => ({ ok: true, data: [] }) as never);
const mockListRoles = mock(async () => ({ ok: true, data: [] }) as never);
const mockToggle = mock(async () => ({ ok: true }) as never);
const mockDelete = mock(async () => ({ ok: true }) as never);
const mockToastSuccess = mock(() => {});
const mockToastError = mock(() => {});

mock.module("server-only", () => ({}));
mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, prefetch: () => {} }),
  useSearchParams: () => ({ get: () => null }),
}));
mock.module("intlayer", () => ({ getLocalizedUrl: (path: string) => path }));
mock.module("next-intlayer", () => ({
  useLocale: () => "zh-CN",
  useIntlayer: (key: string) => {
    if (key === "admin-banners") return contentDict;
    if (key === "admin-pages") return adminPagesDict;
    if (key === "placements") return placementNodes;
    return {};
  },
}));

mock.module("@/actions/content", () => ({
  adminListBanners: mockList,
  adminListPlacements: mockPlacements,
  adminListAnnouncementOptions: mockAnnouncementOptions,
  adminToggleBannerActive: mockToggle,
  adminDeleteBanner: mockDelete,
}));
mock.module("@/actions/roles", () => ({
  adminListRoles: mockListRoles,
  adminListRoleOptions: mockListRoles,
}));
mock.module("sonner", () => ({ toast: { success: mockToastSuccess, error: mockToastError } }));
mock.module("@/lib/i18n/use-app-formatter", () => ({
  useAppFormatter: () => ({
    formatDate: (d: Date) => d.toISOString(),
    formatNumber: (n: number) => String(n),
    formatRelativeTime: () => "recent",
  }),
}));

mock.module("@/app/[locale]/admin/content/banners/banner-form-sheet", () => ({
  BannerFormSheet: (props: Record<string, unknown>) => {
    sheetProps.push(props);
    return <div data-slot="banner-form-sheet" data-open={String(props.open)} />;
  },
}));

mock.module("@/components/semantic/EmptyState", () => ({
  default: ({ type, description }: { type: string; description?: string }) => (
    <div data-slot="empty-state" data-type={type}>
      {description}
    </div>
  ),
}));

mock.module("@/components/ui/select", () => {
  const ReactNS = require("react");
  const stub =
    (slot: string) =>
    ({ children, ...props }: Record<string, unknown> & { children?: React.ReactNode }) =>
      ReactNS.createElement("div", { ...props, "data-slot": slot }, children as React.ReactNode);
  return {
    Select: (props: Record<string, unknown>) => {
      selectProps.push(props);
      // 过滤组件专有 props，避免 React 透传到 DOM 节点
      const rest = { ...props };
      delete rest.onValueChange;
      delete rest.value;
      return stub("select")(rest);
    },
    SelectTrigger: stub("select-trigger"),
    SelectValue: stub("select-value"),
    SelectContent: stub("select-content"),
    SelectItem: stub("select-item"),
  };
});

const { default: BannersPage } = await import("./page");

const PLACEMENT_WEB: PlacementOption = {
  id: "p1",
  code: "web_home_top",
  name: "首页顶部",
  channel: "web",
  width: 1920,
  height: 600,
  mediaModes: "image",
  isActive: true,
};
const PLACEMENT_LEGACY: PlacementOption = {
  id: "p2",
  code: "legacy_slot",
  name: "旧运营位",
  channel: "api",
  width: 1080,
  height: 1920,
  mediaModes: "image_video",
  isActive: false,
};

/** 构造列表行数据（仅覆盖用例关心的字段，其余取默认值） */
function row(overrides: Partial<BannerItem> & Pick<BannerItem, "id" | "title">): BannerItem {
  return {
    imageUrl: `https://cdn.example.com/${overrides.id}.png`,
    mediaUrl: null,
    mediaType: null,
    linkType: "url",
    linkValue: "https://shop.example.com/promo",
    linkTarget: "_self",
    placement: { code: "web_home_top", width: 1920, height: 600, mediaModes: "image" },
    placementId: "p1",
    channels: ["web"],
    visibleToRoles: null,
    sortOrder: 10,
    isActive: true,
    startsAt: null,
    endsAt: null,
    status: "active",
    createdAt: "2026-07-01T00:00:00.000Z",
    ...overrides,
  };
}

/** 展示中：字典命中运营位 + 有限时间窗两端 + URL 跳转 */
const ROW_ACTIVE = row({
  id: "b1",
  title: "春季大促",
  placementId: "p1",
  sortOrder: 10,
  isActive: true,
  status: "active",
  startsAt: "2026-08-01T00:00:00.000Z",
  endsAt: "2026-09-01T00:00:00.000Z",
});
/** 未开始：字典缺失的运营位回落 code + 公告跳转 + 无时间窗 */
const ROW_UPCOMING = row({
  id: "b2",
  title: "元旦预告",
  placementId: "p2",
  sortOrder: 20,
  isActive: false,
  status: "upcoming",
  linkType: "announcement",
  linkValue: "an1",
});
/** 已结束：运营位已下线（库中无匹配行）+ 无跳转 + 仅结束时间 */
const ROW_EXPIRED = row({
  id: "b3",
  title: "旧活动归档",
  placementId: "p9",
  sortOrder: 30,
  isActive: true,
  status: "expired",
  linkType: "none",
  linkValue: null,
  endsAt: "2026-07-01T00:00:00.000Z",
});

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

/** 刷新 effect / promise 微任务队列 */
async function flush() {
  await act(async () => {});
}

function findButton(root: ParentNode, text: string): HTMLButtonElement {
  const btn = Array.from(root.querySelectorAll("button")).find((b) => b.textContent?.includes(text));
  expect(btn).toBeTruthy();
  return btn as HTMLButtonElement;
}

/** 分页控件（统一 ListPagination 渲染为 button[aria-label]） */
function findPageControl(root: ParentNode, label: string): HTMLElement {
  const el = root.querySelector<HTMLElement>(`[aria-label='${label}']`);
  if (!el) throw new Error(`page control not found: ${label}`);
  return el;
}

/** 弹层 portal 选择器：表单用 role="dialog"，危险确认统一为 ConfirmDialog 的 role="alertdialog" */
const DIALOG_SELECTOR = '[role="dialog"], [role="alertdialog"]';

/** 在弹层内按键名查找按钮 */
function findDialogButton(text: string): HTMLButtonElement {
  const btn = Array.from(document.body.querySelectorAll(`${DIALOG_SELECTOR} button`)).find((b) =>
    b.textContent?.includes(text),
  );
  if (!btn) throw new Error(`dialog button not found: ${text}`);
  return btn as HTMLButtonElement;
}

function setInputValue(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

/** 取最近一次渲染的三个筛选 Select（状态 / 渠道 / 运营位） */
function filterSelects() {
  const latest = selectProps.slice(-3);
  return {
    status: latest[0].onValueChange as (v: string) => void,
    channel: latest[1].onValueChange as (v: string) => void,
    placement: latest[2].onValueChange as (v: string) => void,
  };
}

beforeEach(() => {
  selectProps.length = 0;
  sheetProps.length = 0;
  mockList.mockReset();
  mockPlacements.mockReset();
  mockAnnouncementOptions.mockReset();
  mockListRoles.mockReset();
  mockToggle.mockReset();
  mockDelete.mockReset();
  mockToastSuccess.mockReset();
  mockToastError.mockReset();
  mockList.mockResolvedValue({ ok: true, data: { items: [], total: 0 } } as never);
  mockPlacements.mockResolvedValue({ ok: true, data: [PLACEMENT_WEB, PLACEMENT_LEGACY] } as never);
  mockAnnouncementOptions.mockResolvedValue({ ok: true, data: [{ id: "an1", title: "维护通知" }] } as never);
  mockListRoles.mockResolvedValue({
    ok: true,
    data: [
      { name: "admin", enabled: true },
      { name: "user", enabled: false },
    ],
  } as never);
  mockToggle.mockResolvedValue({ ok: true } as never);
  mockDelete.mockResolvedValue({ ok: true } as never);
});

describe("Banner 管理页（US-01 列表 / US-03 筛选 / US-04 启停 / US-05 删除 / US-18 表单）", () => {
  it("首次渲染显示骨架屏，随后渲染表格行（运营位/跳转/状态/时间窗）并下发下拉数据源", async () => {
    mockList.mockResolvedValue({
      ok: true,
      data: { items: [ROW_ACTIVE, ROW_UPCOMING, ROW_EXPIRED], total: 3 },
    } as never);
    const { container, unmount } = renderComponent(React.createElement(BannersPage));

    // 加载中：骨架屏而非表格
    expect(container.querySelector("[data-slot='skeleton']")).not.toBeNull();
    expect(container.querySelector("[data-slot='table']")).toBeNull();

    await flush();
    expect(mockList).toHaveBeenCalledWith({
      page: 1,
      pageSize: 20,
      search: "",
      status: "all",
      channel: undefined,
      placementId: undefined,
    });
    expect(container.querySelector("[data-slot='skeleton']")).toBeNull();
    expect(container.querySelectorAll("[data-slot='table-row']").length).toBe(4); // 表头 + 3 行
    expect(container.textContent).toContain(ROW_ACTIVE.title);
    expect(container.textContent).toContain(ROW_UPCOMING.title);
    // 缩略图：每行一张，src/alt 来自行数据
    const thumbs = container.querySelectorAll("img");
    expect(thumbs.length).toBe(3);
    expect(thumbs[0].getAttribute("src")).toBe(ROW_ACTIVE.imageUrl);
    expect(thumbs[0].getAttribute("alt")).toBe(ROW_ACTIVE.title);
    // 单元格取值集合（跳转/排序/运营位列的逐格断言）
    const cells = Array.from(container.querySelectorAll("[data-slot='table-cell']")).map((cell) => cell.textContent);
    // 运营位：字典命中显示中文名 + 尺寸；字典缺失回落 code
    expect(container.textContent).toContain(`${placementNodes.web_home_top.value} (1920×600)`);
    expect(container.textContent).toContain("legacy_slot (1080×1920)");
    // 运营位已下线（列表无匹配）→ 直接展示 id
    expect(cells).toContain("p9");
    // 跳转列：公告锚点 / 链接值 / 无跳转占位；排序列取行数据
    expect(cells).toContain("公告:an1");
    expect(cells).toContain("https://shop.example.com/promo");
    expect(cells).toContain("-");
    expect(cells).toContain("30");
    // 派生状态标签（字典文案）
    expect(container.textContent).toContain(contentDict.statusActive);
    expect(container.textContent).toContain(contentDict.statusUpcoming);
    expect(container.textContent).toContain(contentDict.statusExpired);
    // 时间窗：两端齐全 / 无窗口双 ∞ / 仅结束
    expect(container.textContent).toContain("2026-08-01T00:00:00.000Z ~ 2026-09-01T00:00:00.000Z");
    expect(container.textContent).toContain("∞ ~ ∞");
    expect(container.textContent).toContain("∞ ~ 2026-07-01T00:00:00.000Z");
    // 行内操作：启用行显示「停用」，停用行显示「启用」
    expect(container.textContent).toContain(contentDict.actionsDisable);
    expect(container.textContent).toContain(contentDict.actionsEnable);
    expect(container.textContent).toContain(contentDict.actionsDelete);

    // 下拉数据源：运营位 / 公告选项 / 系统角色（禁用角色带后缀标识）
    expect(mockPlacements).toHaveBeenCalledTimes(1);
    expect(mockAnnouncementOptions).toHaveBeenCalledTimes(1);
    expect(mockListRoles).toHaveBeenCalledTimes(1);
    const sheet = sheetProps[sheetProps.length - 1];
    expect(sheet.placements).toEqual([PLACEMENT_WEB, PLACEMENT_LEGACY]);
    expect(sheet.announcementOptions).toEqual([{ id: "an1", title: "维护通知" }]);
    expect(sheet.roleOptions).toEqual([
      { name: "admin", label: "admin" },
      { name: "user", label: `user${contentDict.formRoleDisabled}` },
    ]);
    unmount();
  });

  it("下拉数据源查询失败时对应选项保持为空（不影响列表）", async () => {
    mockPlacements.mockResolvedValue({ ok: false, error: { message: "无权限" } } as never);
    mockAnnouncementOptions.mockResolvedValue({ ok: false, error: { message: "无权限" } } as never);
    mockListRoles.mockResolvedValue({ ok: false, error: { message: "无权限" } } as never);
    mockList.mockResolvedValue({ ok: true, data: { items: [ROW_ACTIVE], total: 1 } } as never);
    const { container, unmount } = renderComponent(React.createElement(BannersPage));
    await flush();

    const sheet = sheetProps[sheetProps.length - 1];
    expect(sheet.placements).toEqual([]);
    expect(sheet.announcementOptions).toEqual([]);
    expect(sheet.roleOptions).toEqual([]);
    expect(container.textContent).toContain(ROW_ACTIVE.title);
    unmount();
  });

  it("列表为空时展示空态", async () => {
    const { container, unmount } = renderComponent(React.createElement(BannersPage));
    await flush();

    const empty = container.querySelector("[data-slot='empty-state']");
    expect(empty?.getAttribute("data-type")).toBe("empty");
    expect(container.querySelector("[data-slot='table']")).toBeNull();
    unmount();
  });

  it("查询返回业务错误时展示错误态与错误信息", async () => {
    mockList.mockResolvedValue({
      ok: false,
      error: { code: "INTERNAL", message: "数据库不可用" },
    } as never);
    const { container, unmount } = renderComponent(React.createElement(BannersPage));
    await flush();

    const empty = container.querySelector("[data-slot='empty-state']");
    expect(empty?.getAttribute("data-type")).toBe("error");
    expect(empty?.textContent).toContain("数据库不可用");
    unmount();
  });

  it("查询抛异常时回落字典错误文案", async () => {
    mockList.mockRejectedValue(new Error("boom") as never);
    const { container, unmount } = renderComponent(React.createElement(BannersPage));
    await flush();

    const empty = container.querySelector("[data-slot='empty-state']");
    expect(empty?.getAttribute("data-type")).toBe("error");
    expect(empty?.textContent).toContain(adminPagesDict["admin-pages.queryFailed"]);
    unmount();
  });

  it("搜索框回车按草稿触发查询并回到第 1 页（IME 组合期间不触发）", async () => {
    const { container, unmount } = renderComponent(React.createElement(BannersPage));
    await flush();
    const input = container.querySelector<HTMLInputElement>("input") as HTMLInputElement;

    await act(async () => {
      setInputValue(input, "  春季  ");
    });
    expect(mockList).toHaveBeenCalledTimes(1);

    // IME 组合中：Enter 不提交
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, isComposing: true }));
    });
    expect(mockList).toHaveBeenCalledTimes(1);

    await act(async () => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    await flush();
    expect(mockList).toHaveBeenCalledTimes(2);
    expect(mockList).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 20,
      search: "春季", // trim 后提交
      status: "all",
      channel: undefined,
      placementId: undefined,
    });
    unmount();
  });

  it("状态/渠道/运营位筛选变更触发带参查询并回到第 1 页", async () => {
    const { unmount } = renderComponent(React.createElement(BannersPage));
    await flush();

    await act(async () => {
      filterSelects().status("expired");
    });
    await flush();
    expect(mockList).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 20,
      search: "",
      status: "expired",
      channel: undefined,
      placementId: undefined,
    });

    await act(async () => {
      filterSelects().channel("api");
    });
    await flush();
    expect(mockList).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 20,
      search: "",
      status: "expired",
      channel: "api",
      placementId: undefined,
    });

    await act(async () => {
      filterSelects().placement("p2");
    });
    await flush();
    expect(mockList).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 20,
      search: "",
      status: "expired",
      channel: "api",
      placementId: "p2",
    });
    unmount();
  });

  it("重置按钮清空搜索与三项筛选", async () => {
    const { container, unmount } = renderComponent(React.createElement(BannersPage));
    await flush();
    const input = container.querySelector<HTMLInputElement>("input") as HTMLInputElement;
    await act(async () => {
      setInputValue(input, "春季");
    });
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    await act(async () => {
      filterSelects().status("active");
    });
    await act(async () => {
      filterSelects().channel("web");
    });
    await act(async () => {
      filterSelects().placement("p1");
    });
    await flush();

    await act(async () => {
      findButton(container, adminPagesDict["admin-pages.reset"]).click();
    });
    await flush();
    expect(mockList).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 20,
      search: "",
      status: "all",
      channel: undefined,
      placementId: undefined,
    });
    expect(input.value).toBe("");
    unmount();
  });

  it("分页：下一页/上一页按页码重新查询，单页时不渲染分页条", async () => {
    mockList.mockResolvedValue({ ok: true, data: { items: [ROW_ACTIVE], total: 45 } } as never);
    const { container, unmount } = renderComponent(React.createElement(BannersPage));
    await flush();
    expect(container.textContent).toContain("1 / 3");

    await act(async () => {
      findPageControl(container, "下一页").click();
    });
    await flush();
    expect(mockList).toHaveBeenLastCalledWith({
      page: 2,
      pageSize: 20,
      search: "",
      status: "all",
      channel: undefined,
      placementId: undefined,
    });
    expect(container.textContent).toContain("2 / 3");

    await act(async () => {
      findPageControl(container, "上一页").click();
    });
    await flush();
    expect(mockList).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 20,
      search: "",
      status: "all",
      channel: undefined,
      placementId: undefined,
    });
    unmount();
  });

  it("分页点击末页下一页不超出总页数", async () => {
    mockList.mockResolvedValue({ ok: true, data: { items: [ROW_ACTIVE], total: 45 } } as never);
    const { container, unmount } = renderComponent(React.createElement(BannersPage));
    await flush();

    await act(async () => {
      findPageControl(container, "下一页").click();
    });
    await flush();
    await act(async () => {
      findPageControl(container, "下一页").click();
    });
    await flush();
    expect(container.textContent).toContain("3 / 3");

    // 已在末页：page 不再增长，查询仍以第 3 页发起
    await act(async () => {
      findPageControl(container, "下一页").click();
    });
    await flush();
    expect(container.textContent).toContain("3 / 3");
    expect(mockList).toHaveBeenLastCalledWith({
      page: 3,
      pageSize: 20,
      search: "",
      status: "all",
      channel: undefined,
      placementId: undefined,
    });
    unmount();
  });

  it("启停：启用行按取反值调用，成功提示并刷新列表", async () => {
    mockList.mockResolvedValue({
      ok: true,
      data: { items: [ROW_ACTIVE, ROW_UPCOMING], total: 2 },
    } as never);
    const { container, unmount } = renderComponent(React.createElement(BannersPage));
    await flush();

    await act(async () => {
      findButton(container, contentDict.actionsDisable).click();
    });
    await flush();
    expect(mockToggle).toHaveBeenCalledWith("b1", false);
    expect(mockToastSuccess).toHaveBeenCalledWith(contentDict.toggled);
    expect(mockList).toHaveBeenCalledTimes(2);

    // 停用行显示「启用」→ 取反为 true
    await act(async () => {
      findButton(container, contentDict.actionsEnable).click();
    });
    await flush();
    expect(mockToggle).toHaveBeenLastCalledWith("b2", true);
    unmount();
  });

  it("启停失败时仅提示错误且不刷新列表", async () => {
    mockList.mockResolvedValue({ ok: true, data: { items: [ROW_ACTIVE], total: 1 } } as never);
    mockToggle.mockResolvedValue({ ok: false, error: { message: "并发冲突" } } as never);
    const { container, unmount } = renderComponent(React.createElement(BannersPage));
    await flush();

    await act(async () => {
      findButton(container, contentDict.actionsDisable).click();
    });
    await flush();
    expect(mockToastError).toHaveBeenCalledWith("并发冲突");
    expect(mockList).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("启停失败且无错误信息时回落通用失败文案", async () => {
    mockList.mockResolvedValue({ ok: true, data: { items: [ROW_ACTIVE], total: 1 } } as never);
    mockToggle.mockResolvedValue({ ok: false } as never);
    const { container, unmount } = renderComponent(React.createElement(BannersPage));
    await flush();

    await act(async () => {
      findButton(container, contentDict.actionsDisable).click();
    });
    await flush();
    expect(mockToastError).toHaveBeenCalledWith("操作失败");
    unmount();
  });

  it("删除：二次确认后按行 id 删除、提示并刷新列表", async () => {
    mockList
      .mockResolvedValueOnce({ ok: true, data: { items: [ROW_ACTIVE], total: 1 } })
      .mockResolvedValue({ ok: true, data: { items: [], total: 0 } });
    const { container, unmount } = renderComponent(React.createElement(BannersPage));
    await flush();

    expect(document.body.querySelector(DIALOG_SELECTOR)).toBeNull();
    await act(async () => {
      findButton(container, contentDict.actionsDelete).click();
    });
    expect(document.body.textContent).toContain(contentDict.deleteConfirm);

    await act(async () => {
      findDialogButton(contentDict.actionsDelete).click();
    });
    await flush();
    expect(mockDelete).toHaveBeenCalledWith("b1");
    expect(mockToastSuccess).toHaveBeenCalledWith(contentDict.deleted);
    expect(mockList).toHaveBeenCalledTimes(2);
    // 成功后关闭确认框
    expect(document.body.querySelector(DIALOG_SELECTOR)).toBeNull();
    unmount();
  });

  it("删除进行中：确认按钮进入禁态并显示「删除中...」", async () => {
    const pendingDelete = Promise.withResolvers<unknown>();
    mockDelete.mockImplementation(() => pendingDelete.promise as never);
    mockList.mockResolvedValue({ ok: true, data: { items: [ROW_ACTIVE], total: 1 } } as never);
    const { container, unmount } = renderComponent(React.createElement(BannersPage));
    await flush();

    await act(async () => {
      findButton(container, contentDict.actionsDelete).click();
    });
    await act(async () => {
      findDialogButton(contentDict.actionsDelete).click();
    });

    const pending = findDialogButton(adminPagesDict["admin-pages.deleting"]);
    expect(pending.disabled).toBe(true);

    await act(async () => {
      pendingDelete.resolve({ ok: true });
    });
    await flush();
    expect(mockToastSuccess).toHaveBeenCalledWith(contentDict.deleted);
    unmount();
  });

  it("删除失败时提示错误并保留弹窗；关闭/取消均可关闭确认框", async () => {
    mockList.mockResolvedValue({ ok: true, data: { items: [ROW_ACTIVE], total: 1 } } as never);
    mockDelete.mockResolvedValue({ ok: false, error: { message: "该 Banner 正在投放" } } as never);
    const { container, unmount } = renderComponent(React.createElement(BannersPage));
    await flush();

    await act(async () => {
      findButton(container, contentDict.actionsDelete).click();
    });
    await act(async () => {
      findDialogButton(contentDict.actionsDelete).click();
    });
    await flush();
    expect(mockToastError).toHaveBeenCalledWith("该 Banner 正在投放");
    expect(document.body.textContent).toContain(contentDict.deleteConfirm);
    // 统一确认弹窗没有关闭叉，Esc 关闭（等价遮罩关闭）
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(document.body.querySelector(DIALOG_SELECTOR)).toBeNull();

    // 再次打开，用取消按钮关闭
    await act(async () => {
      findButton(container, contentDict.actionsDelete).click();
    });
    await act(async () => {
      findDialogButton(adminPagesDict["admin-pages.cancel"]).click();
    });
    expect(document.body.querySelector(DIALOG_SELECTOR)).toBeNull();
    unmount();
  });

  it("「新增 Banner」与行内「编辑」分别以空/行数据打开表单 Sheet", async () => {
    mockList.mockResolvedValue({ ok: true, data: { items: [ROW_ACTIVE], total: 1 } } as never);
    const { container, unmount } = renderComponent(React.createElement(BannersPage));
    await flush();

    expect(sheetProps[sheetProps.length - 1].open).toBe(false);

    await act(async () => {
      findButton(container, contentDict.add).click();
    });
    expect(sheetProps[sheetProps.length - 1].open).toBe(true);
    expect(sheetProps[sheetProps.length - 1].editing).toBeNull();

    await act(async () => {
      findButton(container, contentDict.actionsEdit).click();
    });
    expect(sheetProps[sheetProps.length - 1].open).toBe(true);
    expect(sheetProps[sheetProps.length - 1].editing).toEqual(ROW_ACTIVE);
    unmount();
  });

  it("表单 Sheet 保存成功后刷新列表，并可关闭抽屉", async () => {
    mockList.mockResolvedValue({ ok: true, data: { items: [ROW_ACTIVE], total: 1 } } as never);
    const { container, unmount } = renderComponent(React.createElement(BannersPage));
    await flush();

    await act(async () => {
      findButton(container, contentDict.add).click();
    });
    const sheet = sheetProps[sheetProps.length - 1];
    await act(async () => {
      (sheet.onSaved as () => void)();
    });
    await flush();
    expect(mockList).toHaveBeenCalledTimes(2);

    await act(async () => {
      (sheet.onOpenChange as (open: boolean) => void)(false);
    });
    expect(sheetProps[sheetProps.length - 1].open).toBe(false);
    unmount();
  });

  it("页面标题与描述来自字典，新增按钮文案来自字典", async () => {
    const { container, unmount } = renderComponent(React.createElement(BannersPage));
    await flush();

    expect(container.textContent).toContain(contentDict.title);
    expect(container.textContent).toContain(contentDict.description);
    expect(findButton(container, contentDict.add)).toBeTruthy();
    unmount();
  });
});
