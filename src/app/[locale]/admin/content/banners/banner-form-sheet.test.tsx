/// <reference lib="dom" />

/**
 * 用户故事：US-02/08/18 —— Banner 表单 Sheet。
 *
 * 作为运营者，我在 Admin 内容管理页点击「新增 Banner」或某行「编辑」时打开表单 Sheet：
 * - 新增时结束时间默认「未来 14 天 00:00」，各字段取空表单默认值；
 * - 编辑时按列表行回填（含 UTC ISO 时间窗 → 本地 datetime-local）；
 * - 选择运营位后消费渠道自动收敛为该运营位渠道，并展示尺寸/媒体模式提示；
 * - 跳转类型决定跳转值控件（url/internal 为文本输入，announcement 为公告下拉）；
 * - 点击保存时按钮进入「保存中…」禁态，并把校验/提交委托给 saveBannerForm。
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

const mockSaveBannerForm = mock(async () => true);

mock.module("server-only", () => ({}));
mock.module("sonner", () => ({ toast: { success: mock(() => {}), error: mock(() => {}) } }));
mock.module("@/app/[locale]/admin/content/banners/banner-form-actions", () => ({
  saveBannerForm: mockSaveBannerForm,
}));
mock.module("next-intlayer", () => ({
  useIntlayer: (key: string) => {
    if (key === "admin-banners") {
      return {
        add: "新增 Banner",
        edit: "编辑 Banner",
        description: "管理首页轮播等运营位的 Banner 投放",
        formTitle: "标题",
        formPlacement: "运营位",
        formImageUrl: "静态图地址（https）",
        formImageUrlHint: "支持 https 外链或站内相对路径",
        formImageUrlInvalid: "地址格式不支持",
        formImageUrlLoadFailed: "预览加载失败：请确认图片地址可公开访问",
        formMediaUrl: "动态图/视频地址（https，可选）",
        formMediaType: "动态媒体类型",
        formLinkType: "跳转类型",
        formLinkValue: "跳转值",
        formLinkTarget: "打开方式",
        formChannels: "消费渠道",
        formChannelWeb: "网页端 (web)",
        formChannelApi: "外部 API (api)",
        formRoles: "可见角色",
        formAllRoles: "全部角色可见",
        formRoleHint: "仅以下角色可见",
        formSortOrder: "排序权重",
        formIsActive: "启用投放",
        formStartsAt: "开始时间",
        formEndsAt: "结束时间",
        formWindowHint: "留空表示不限",
        linkTypeNone: "无跳转",
        linkTypeUrl: "URL 地址",
        linkTypeInternal: "站内路径",
        linkTypeAnnouncement: "关联公告",
        linkTargetSelf: "当前页打开",
        linkTargetBlank: "新标签打开",
        mediaTypeImage: "动态图",
        mediaTypeVideo: "视频",
        selectAnnouncement: "选择公告",
      };
    }
    if (key === "admin-pages") {
      return { "admin-pages.save": "保存", "admin-pages.saving": "保存中..." };
    }
    if (key === "placements") {
      return {
        web_home_top: { value: "首页顶部轮播" },
        sizeHint: { value: "尺寸 {width}×{height}" },
        mediaHint: { value: "媒体模式：{mode}" },
        mediaImage: { value: "静态图" },
        mediaImageVideo: { value: "静态图/视频" },
      };
    }
    return {};
  },
}));

const { BannerFormSheet } = await import("./banner-form-sheet");

const PLACEMENT_IMAGE = {
  id: "p1",
  code: "web_home_top",
  name: "首页顶部",
  channel: "web",
  width: 1920,
  height: 600,
  mediaModes: "image" as const,
  isActive: true,
};
const PLACEMENT_VIDEO = {
  id: "p2",
  code: "app_splash",
  name: "APP 启动位",
  channel: "api",
  width: 1080,
  height: 1920,
  mediaModes: "image_video" as const,
  isActive: true,
};
const ANNOUNCEMENT = { id: "ann_1", title: "服务维护公告" };

const EDITING_ITEM = {
  id: "b1",
  title: "春节轮播",
  imageUrl: "https://cdn.example.com/a.png",
  mediaUrl: "https://cdn.example.com/a.mp4",
  mediaType: "video" as const,
  linkType: "announcement" as const,
  linkValue: "ann_1",
  linkTarget: "_blank" as const,
  placement: { code: "web_home_top", width: 1920, height: 600, mediaModes: "image" as const },
  placementId: "p1",
  channels: ["web"],
  visibleToRoles: ["admin"],
  sortOrder: 5,
  isActive: true,
  startsAt: "2026-03-05T00:30:00.000Z",
  endsAt: "2026-03-20T16:45:00.000Z",
  status: "active" as const,
  createdAt: "2026-03-01T00:00:00.000Z",
};

interface RenderOptions {
  open?: boolean;
  editing?: typeof EDITING_ITEM | null;
  placements?: Array<typeof PLACEMENT_IMAGE>;
  announcementOptions?: Array<{ id: string; title: string }>;
}

function renderSheet(options: RenderOptions = {}) {
  const onOpenChange = mock(() => {});
  const onSaved = mock(() => {});
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      React.createElement(BannerFormSheet, {
        open: options.open ?? true,
        onOpenChange,
        editing: options.editing ?? null,
        placements: options.placements ?? [PLACEMENT_IMAGE],
        announcementOptions: options.announcementOptions ?? [ANNOUNCEMENT],
        roleOptions: [
          { name: "admin", label: "admin" },
          { name: "user", label: "user" },
        ],
        onSaved,
      }),
    );
  });
  return {
    container,
    onOpenChange,
    onSaved,
    unmount: () => {
      act(() => root.unmount());
      document.body.removeChild(container);
    },
  };
}

/** Sheet 经 Portal 渲染到 document.body */
function sheet(): HTMLElement {
  const el = document.body.querySelector<HTMLElement>('[data-slot="sheet-content"]');
  if (!el) throw new Error("sheet content not rendered");
  return el;
}

function comboboxes(): HTMLElement[] {
  return Array.from(sheet().querySelectorAll<HTMLElement>('[role="combobox"]'));
}

/** Radix Select 打开下拉 */
async function openSelect(index: number) {
  await act(async () => {
    comboboxes()[index].dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await act(async () => {});
}

/** Radix Select 选中当前展开下拉中的某一项 */
async function pickOption(text: string) {
  const option = Array.from(document.body.querySelectorAll('[role="option"]')).find((o) =>
    o.textContent?.includes(text),
  );
  expect(option).toBeTruthy();
  await act(async () => {
    option?.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    option?.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
    option?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await act(async () => {});
}

function input(selector: string): HTMLInputElement {
  const el = sheet().querySelector<HTMLInputElement>(selector);
  if (!el) throw new Error(`input not found: ${selector}`);
  return el;
}

function setInputValue(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

function findButton(root: ParentNode, text: string): HTMLButtonElement {
  const btn = Array.from(root.querySelectorAll("button")).find((b) => b.textContent?.includes(text));
  expect(btn).toBeTruthy();
  return btn as HTMLButtonElement;
}

/** 按 label 文案定位 Radix Checkbox */
function checkboxByLabel(text: string): HTMLButtonElement {
  const label = Array.from(sheet().querySelectorAll("label")).find((l) => l.textContent?.includes(text));
  expect(label).toBeTruthy();
  return label?.querySelector<HTMLButtonElement>('[role="checkbox"]') as HTMLButtonElement;
}

beforeEach(() => {
  mockSaveBannerForm.mockReset();
  mockSaveBannerForm.mockResolvedValue(true);
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("BannerFormSheet（US-02 Banner 新建/编辑表单）", () => {
  it("新增：Sheet 渲染到 body，标题为空且结束时间默认未来 14 天 00:00", () => {
    const { unmount } = renderSheet();
    expect(sheet().textContent).toContain("新增 Banner");
    expect(input("#banner-title").value).toBe("");
    expect(input("#banner-image").value).toBe("");
    expect(input("#banner-ends").value).toMatch(/^\d{4}-\d{2}-\d{2}T00:00$/);
    // 未选择运营位时不展示尺寸提示
    expect(sheet().textContent).not.toContain("尺寸 1920×600");
    unmount();
  });

  it("编辑：按列表行回填（标题/图片/时间窗转本地值），标题为「编辑 Banner」", () => {
    const { unmount } = renderSheet({ editing: EDITING_ITEM });
    expect(sheet().textContent).toContain("编辑 Banner");
    expect(input("#banner-title").value).toBe("春节轮播");
    expect(input("#banner-image").value).toBe("https://cdn.example.com/a.png");
    expect(input("#banner-media").value).toBe("https://cdn.example.com/a.mp4");
    expect(input("#banner-starts").value).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(input("#banner-ends").value).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    // 关联公告型跳转回填公告下拉值
    expect(sheet().textContent).toContain("服务维护公告");
    unmount();
  });

  it("输入静态图地址后展示预览图，并同步标题/媒体字段", async () => {
    const { unmount } = renderSheet();
    await act(async () => {
      setInputValue(input("#banner-title"), "春季活动");
      setInputValue(input("#banner-image"), "https://cdn.example.com/spring.png");
      setInputValue(input("#banner-media"), "https://cdn.example.com/spring.mp4");
    });
    const preview = sheet().querySelector<HTMLImageElement>("img");
    expect(preview?.getAttribute("src")).toBe("https://cdn.example.com/spring.png");
    expect(input("#banner-title").value).toBe("春季活动");
    expect(input("#banner-media").value).toBe("https://cdn.example.com/spring.mp4");
    unmount();
  });

  it("预览图加载失败时显示提示，重新输入后恢复预览", async () => {
    const { unmount } = renderSheet();
    await act(async () => {
      setInputValue(input("#banner-image"), "https://cdn.example.com/broken.png");
    });
    const preview = sheet().querySelector<HTMLImageElement>("img");
    await act(async () => {
      preview?.dispatchEvent(new Event("error"));
    });
    expect(sheet().querySelector("img")).toBeNull();
    expect(sheet().textContent).toContain("预览加载失败");

    await act(async () => {
      setInputValue(input("#banner-image"), "https://cdn.example.com/fixed.png");
    });
    expect(sheet().querySelector<HTMLImageElement>("img")?.getAttribute("src")).toBe(
      "https://cdn.example.com/fixed.png",
    );
    unmount();
  });

  it("选择运营位：渠道收敛为运营位渠道，并展示尺寸/媒体模式提示（静态图位）", async () => {
    const { unmount } = renderSheet({ placements: [PLACEMENT_IMAGE, PLACEMENT_VIDEO] });
    await openSelect(0);
    await pickOption("web_home_top");
    expect(sheet().textContent).toContain("尺寸 1920×600");
    expect(sheet().textContent).toContain("媒体模式：静态图");
    // web 渠道勾选、api 渠道未勾选（收敛为运营位渠道）
    expect(checkboxByLabel("网页端 (web)").getAttribute("aria-checked")).toBe("true");
    expect(checkboxByLabel("外部 API (api)").getAttribute("aria-checked")).toBe("false");
    unmount();
  });

  it("选择媒体模式为 image_video 的运营位：提示展示「静态图/视频」", async () => {
    const { unmount } = renderSheet({ placements: [PLACEMENT_VIDEO] });
    await openSelect(0);
    await pickOption("app_splash");
    expect(sheet().textContent).toContain("尺寸 1080×1920");
    expect(sheet().textContent).toContain("媒体模式：静态图/视频");
    unmount();
  });

  it("跳转类型 url：展示打开方式下拉与 URL 输入框", async () => {
    const { unmount } = renderSheet();
    await openSelect(2);
    await pickOption("URL 地址");
    // placement / mediaType / linkType / linkTarget 四个下拉
    expect(comboboxes()).toHaveLength(4);
    expect(input("#banner-link").placeholder).toBe("https://");
    await act(async () => {
      setInputValue(input("#banner-link"), "https://example.com/landing");
    });
    expect(input("#banner-link").value).toBe("https://example.com/landing");
    // 打开方式可切换为新标签打开：触发器回显所选值（下拉关闭后选项不再渲染）
    await openSelect(3);
    await pickOption("新标签打开");
    expect(comboboxes()[3].textContent).toContain("新标签打开");
    expect(comboboxes()[3].textContent).not.toContain("当前页打开");
    unmount();
  });

  it("消费窗口：修改开始/结束时间写回表单", async () => {
    const { unmount } = renderSheet();
    await act(async () => {
      setInputValue(input("#banner-starts"), "2030-01-01T08:00");
      setInputValue(input("#banner-ends"), "2030-01-14T00:00");
    });
    expect(input("#banner-starts").value).toBe("2030-01-01T08:00");
    expect(input("#banner-ends").value).toBe("2030-01-14T00:00");
    unmount();
  });

  it("跳转类型 internal：跳转值输入框给出站内路径占位", async () => {
    const { unmount } = renderSheet();
    await openSelect(2);
    await pickOption("站内路径");
    expect(input("#banner-link").placeholder).toBe("/announcements");
    expect(comboboxes()).toHaveLength(3);
    unmount();
  });

  it("跳转类型 announcement：跳转值为公告下拉，可选中公告", async () => {
    const { unmount } = renderSheet({
      announcementOptions: [ANNOUNCEMENT, { id: "ann_2", title: "版本更新公告" }],
    });
    await openSelect(2);
    await pickOption("关联公告");
    expect(sheet().querySelector("#banner-link")).toBeNull();
    await openSelect(3);
    await pickOption("版本更新公告");
    // 选中后触发器展示所选公告标题
    expect(sheet().textContent).toContain("版本更新公告");
    unmount();
  });

  it("媒体类型与消费渠道/启停开关可编辑", async () => {
    const { unmount } = renderSheet();
    await openSelect(1);
    await pickOption("视频");
    expect(sheet().textContent).toContain("视频");
    await act(async () => {
      checkboxByLabel("外部 API (api)").click();
    });
    expect(checkboxByLabel("外部 API (api)").getAttribute("aria-checked")).toBe("false");
    await act(async () => {
      checkboxByLabel("启用投放").click();
    });
    expect(checkboxByLabel("启用投放").getAttribute("aria-checked")).toBe("false");
    unmount();
  });

  it("排序权重填入非数字时归一化为 0", async () => {
    const { unmount } = renderSheet();
    const sortInput = sheet().querySelector<HTMLInputElement>('input[type="number"]');
    await act(async () => {
      setInputValue(sortInput as HTMLInputElement, "");
    });
    await act(async () => {
      findButton(sheet(), "保存").click();
    });
    expect(mockSaveBannerForm.mock.calls[0][0]).toMatchObject({ sortOrder: 0 });
    unmount();
  });

  it("保存：按钮进入「保存中…」禁态，提交后恢复并把表单交给 saveBannerForm", async () => {
    let resolveSave: (value: boolean) => void = () => {};
    mockSaveBannerForm.mockImplementation(
      () =>
        new Promise<boolean>((resolve) => {
          resolveSave = resolve;
        }),
    );
    const { onOpenChange, onSaved, unmount } = renderSheet();
    await act(async () => {
      setInputValue(input("#banner-title"), "春季活动");
    });
    const saveButton = findButton(sheet(), "保存");
    await act(async () => {
      saveButton.click();
    });
    expect(sheet().textContent).toContain("保存中...");
    expect(findButton(sheet(), "保存中...").disabled).toBe(true);
    expect(mockSaveBannerForm).toHaveBeenCalledTimes(1);
    const [form, editing, savedCallback, openChangeCallback] = mockSaveBannerForm.mock.calls[0];
    expect(form).toMatchObject({ title: "春季活动", linkType: "none", isActive: true });
    expect(editing).toBeNull();
    expect(savedCallback).toBe(onSaved);
    expect(openChangeCallback).toBe(onOpenChange);
    await act(async () => {
      resolveSave(true);
    });
    expect(sheet().textContent).toContain("保存");
    expect(findButton(sheet(), "保存").disabled).toBe(false);
    unmount();
  });

  it("编辑态保存：把编辑对象透传给 saveBannerForm", async () => {
    const { unmount } = renderSheet({ editing: EDITING_ITEM });
    await act(async () => {
      findButton(sheet(), "保存").click();
    });
    expect(mockSaveBannerForm.mock.calls[0][1]).toBe(EDITING_ITEM);
    unmount();
  });

  it("open=false 时不渲染 Sheet 内容", () => {
    const { unmount } = renderSheet({ open: false });
    expect(document.body.querySelector('[data-slot="sheet-content"]')).toBeNull();
    unmount();
  });
});
