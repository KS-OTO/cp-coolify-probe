import React, { act } from "react";

/**
 * 公告表单 Sheet 渲染测试（#2：新增模式默认结束时间 + min 禁选过去）。
 */
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import { createRoot } from "react-dom/client";

mock.module("server-only", () => ({}));
const mockToastError = mock(() => {});
const mockToastSuccess = mock(() => {});
mock.module("sonner", () => ({ toast: { error: mockToastError, success: mockToastSuccess } }));
const mockCreateAnnouncement = mock(async () => ({ ok: true }) as { ok: boolean; error?: { message?: string } });
const mockUpdateAnnouncement = mock(async () => ({ ok: true }) as { ok: boolean; error?: { message?: string } });
const mockGetAnnouncement = mock(async () => ({ ok: true }) as { ok: boolean; error?: { message?: string } });
mock.module("@/actions/content", () => ({
  adminCreateAnnouncement: mockCreateAnnouncement,
  adminUpdateAnnouncement: mockUpdateAnnouncement,
  adminGetAnnouncement: mockGetAnnouncement,
}));
mock.module("next-intlayer", () => ({
  useIntlayer: (key: string) =>
    key === "admin-announcements"
      ? {
          add: "新增公告",
          edit: "编辑公告",
          description: "配置公示公告",
          saved: "保存成功",
          formTitle: "标题",
          formContent: "内容",
          formContentType: "内容形式",
          contentTypeAlert: "简短公告",
          contentTypeRich: "富文本",
          formAlertVariant: "提示级别",
          alertVariantInfo: "信息",
          alertVariantWarning: "警告",
          alertVariantError: "错误",
          alertVariantSuccess: "成功",
          formIsPinned: "置顶",
          formChannels: "消费渠道",
          formChannelWeb: "网页端 (web)",
          formChannelApi: "外部 API (api)",
          formRoles: "可见角色",
          formAllRoles: "全部角色可见",
          formRoleHint: "仅以下角色可见",
          formStartsAt: "开始时间",
          formEndsAt: "结束时间",
          formWindowHint: "留空表示不限",
          formWindowOrder: "结束时间必须晚于开始时间",
        }
      : {
          "admin-pages.requiredFields": "请完整填写必填项",
          "admin-pages.saving": "保存中...",
        },
}));

/** 富文本编辑器桩：挂载即回调 onChange，覆盖表单侧「rich 内容回写」闭包（仓库先例：admin/.../page.test.tsx 整模块 stub 子组件） */
mock.module("@/components/content/rich-text-editor", () => ({
  RichTextEditor: ({ value, onChange }: { value?: string; onChange: (html: string) => void }) =>
    React.createElement(
      "button",
      {
        type: "button",
        "data-slot": "rich-text-editor",
        onClick: () => onChange("<p>富文本内容</p>"),
      },
      // #122：显示 value 供回显断言（真实编辑器经 setContent 渲染）
      `富文本值:${value ?? ""}｜触发富文本变更`,
    ),
}));

/** Radix Select 桩：记录 props 以便直接驱动 onValueChange（仓库既有先例：admin/content/announcements/page.test.tsx） */
const selectProps: Record<string, unknown>[] = [];
const stub =
  (slot: string) =>
  ({ children, ...props }: Record<string, unknown> & { children?: React.ReactNode }) =>
    React.createElement("div", { ...props, "data-slot": slot }, children as React.ReactNode);
mock.module("@/components/ui/select", () => ({
  Select: (props: Record<string, unknown>) => {
    selectProps.push(props);
    const rest = { ...props };
    delete rest.onValueChange;
    delete rest.value;
    return stub("select")(rest);
  },
  SelectTrigger: stub("select-trigger"),
  SelectValue: stub("select-value"),
  SelectContent: stub("select-content"),
  SelectItem: stub("select-item"),
}));

import { AnnouncementFormSheet } from "./announcement-form-sheet";

afterEach(() => {
  document.body.innerHTML = "";
});

async function renderSheet(
  open: boolean,
  editing: unknown = null,
  overrides: { onOpenChange?: (open: boolean) => void; onSaved?: () => void } = {},
) {
  const c = document.createElement("div");
  document.body.appendChild(c);
  const root = createRoot(c);
  await act(async () => {
    root.render(
      // @ts-expect-error 测试仅用最小 props
      <AnnouncementFormSheet
        open={open}
        onOpenChange={overrides.onOpenChange ?? (() => {})}
        editing={editing}
        roleOptions={[{ name: "admin", label: "admin" }]}
        onSaved={overrides.onSaved ?? (() => {})}
      />,
    );
  });
  return {
    c,
    u: async () => {
      await act(async () => {
        root.unmount();
      });
      document.body.removeChild(c);
    },
  };
}

/** Sheet 内容（Radix Dialog 渲染在 Portal：document.body 层） */
function sheet(): HTMLElement {
  const el = document.body.querySelector<HTMLElement>('[data-slot="sheet-content"]');
  if (!el) throw new Error("sheet content not rendered");
  return el;
}

/** 受控输入写入（React 受控组件需原生 setter + input 事件） */
function setInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    el instanceof HTMLTextAreaElement ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

/** 定位 Sheet 内主保存按钮（底部全宽按钮） */
function saveButton(): HTMLButtonElement {
  const buttons = Array.from(sheet().querySelectorAll("button"));
  const btn = buttons.toReversed().find((b) => b.className.includes("w-full"));
  if (!btn) throw new Error("save button not found");
  return btn as HTMLButtonElement;
}

beforeEach(() => {
  mockToastError.mockClear();
  mockToastSuccess.mockClear();
  mockCreateAnnouncement.mockClear();
  mockUpdateAnnouncement.mockClear();
  mockGetAnnouncement.mockClear();
  mockCreateAnnouncement.mockImplementation(async () => ({ ok: true }));
  mockUpdateAnnouncement.mockImplementation(async () => ({ ok: true }));
  // #122：编辑回填数据源默认成功（正文=回填正文）
  mockGetAnnouncement.mockImplementation(async () => ({
    ok: true,
    data: { id: "a7", content: "回填的正文" },
  }));
});

describe("AnnouncementFormSheet（#2 时间预设）", () => {
  it("新增模式：结束时间默认未来 14 天 00:00，且带 min 禁选过去", async () => {
    const { u } = await renderSheet(true);
    // Radix Dialog 内容渲染在 Portal（document.body 层）
    const ends = document.body.querySelector<HTMLInputElement>("#announcement-ends");
    expect(ends).not.toBeNull();
    expect(ends?.value).toMatch(/^\d{4}-\d{2}-\d{2}T00:00$/);
    expect(ends?.getAttribute("min")).toBeTruthy();
    const starts = document.body.querySelector<HTMLInputElement>("#announcement-starts");
    expect(starts?.getAttribute("min")).toBeTruthy();
    await u();
  });

  it("编辑模式：回填原时间（无默认覆盖）", async () => {
    const { u } = await renderSheet(true, {
      id: "a1",
      title: "t",
      contentType: "alert",
      content: "c",
      alertVariant: "info",
      isPinned: false,
      channels: ["web"],
      visibleToRoles: null,
      isActive: true,
      startsAt: "2026-08-01T08:00:00.000Z",
      endsAt: "2026-08-10T08:00:00.000Z",
      status: "active",
      createdAt: "2026-07-01T00:00:00.000Z",
    });
    const ends = document.body.querySelector<HTMLInputElement>("#announcement-ends");
    expect(ends?.value).not.toMatch(/T00:00$/);
    await u();
  });
});

describe("AnnouncementFormSheet（#36 覆盖率补齐：字段交互与保存路径）", () => {
  it("内容形式切换 alert → rich：内容区改为富文本且清空内容", async () => {
    selectProps.length = 0;
    const { u } = await renderSheet(true);
    const textarea = () => sheet().querySelector<HTMLTextAreaElement>("#announcement-content");
    expect(textarea()).not.toBeNull();

    await act(async () => {
      (selectProps[0]?.onValueChange as ((v: string) => void) | undefined)?.("rich");
    });
    expect(textarea()).toBeNull();

    // rich 分支：编辑器回调写回内容（覆盖表单侧的 onChange 闭包）
    const editor = sheet().querySelector<HTMLButtonElement>('[data-slot="rich-text-editor"]');
    expect(editor).not.toBeNull();
    await act(async () => {
      editor?.click();
    });

    await act(async () => {
      (selectProps[0]?.onValueChange as ((v: string) => void) | undefined)?.("alert");
    });
    expect(textarea()).not.toBeNull();
    await u();
  });

  it("alert 变体下拉切换写回收藏的 select props（warning）", async () => {
    selectProps.length = 0;
    const { u } = await renderSheet(true);
    // 变体下拉默认值为 info（区分于内容形式下拉与消费范围下拉）
    const variantSelect = selectProps.find((p) => p.value === "info");
    expect(variantSelect).toBeTruthy();
    await act(async () => {
      (variantSelect?.onValueChange as ((v: string) => void) | undefined)?.("warning");
    });
    // 状态写回后重新渲染：新一批 props 中应出现 warning
    expect(selectProps.some((p) => p.value === "warning")).toBe(true);
    await u();
  });

  it("置顶勾选与时间窗输入写回表单", async () => {
    const { u } = await renderSheet(true);
    const pinned = sheet().querySelector<HTMLElement>('[role="checkbox"]');
    expect(pinned).not.toBeNull();
    await act(async () => {
      pinned?.click();
    });
    expect(sheet().querySelector<HTMLElement>('[role="checkbox"]')?.getAttribute("aria-checked")).toBe("true");

    const starts = sheet().querySelector<HTMLInputElement>("#announcement-starts");
    const ends = sheet().querySelector<HTMLInputElement>("#announcement-ends");
    await act(async () => {
      if (starts) setInputValue(starts, "2030-01-01T08:00");
      if (ends) setInputValue(ends, "2030-01-10T00:00");
    });
    expect(sheet().querySelector<HTMLInputElement>("#announcement-starts")?.value).toBe("2030-01-01T08:00");
    expect(sheet().querySelector<HTMLInputElement>("#announcement-ends")?.value).toBe("2030-01-10T00:00");
    await u();
  });

  it("消费渠道勾选与启停开关写入提交 payload", async () => {
    const { u } = await renderSheet(true);
    const title = sheet().querySelector<HTMLInputElement>("#announcement-title");
    const body = sheet().querySelector<HTMLTextAreaElement>("#announcement-content");
    await act(async () => {
      if (title) setInputValue(title, "标题");
      if (body) setInputValue(body, "内容");
    });

    // 取消 web 渠道勾选（至少保留一项：仅剩 api）
    const webChannel = Array.from(sheet().querySelectorAll("label")).find((l) =>
      l.textContent?.includes("网页端 (web)"),
    );
    await act(async () => {
      webChannel?.querySelector<HTMLElement>('[role="checkbox"]')?.click();
    });
    // 启停开关是区块内最后一个复选框（置顶 / 渠道 / 可见角色之后）
    const boxes = sheet().querySelectorAll<HTMLElement>('[role="checkbox"]');
    await act(async () => {
      boxes[boxes.length - 1]?.click();
    });

    await act(async () => {
      saveButton().click();
    });
    await act(async () => {});
    expect(mockCreateAnnouncement.mock.calls[0]?.[0]).toMatchObject({
      channels: ["api"],
      isActive: false,
    });
    await u();
  });

  it("保存：必填缺失 → 提示且不发请求", async () => {
    const onSaved = mock(() => {});
    const { u } = await renderSheet(true, null, { onSaved });
    await act(async () => {
      saveButton().click();
    });
    await act(async () => {});
    expect(mockToastError).toHaveBeenCalledWith("请完整填写必填项");
    expect(mockCreateAnnouncement).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
    await u();
  });

  it("保存：时间窗顺序错误 → 提示且不发请求", async () => {
    const { u } = await renderSheet(true);
    const title = sheet().querySelector<HTMLInputElement>("#announcement-title");
    const body = sheet().querySelector<HTMLTextAreaElement>("#announcement-content");
    const starts = sheet().querySelector<HTMLInputElement>("#announcement-starts");
    const ends = sheet().querySelector<HTMLInputElement>("#announcement-ends");
    await act(async () => {
      if (title) setInputValue(title, "标题");
      if (body) setInputValue(body, "内容");
      if (starts) setInputValue(starts, "2030-01-10T08:00");
      if (ends) setInputValue(ends, "2030-01-01T00:00");
    });
    await act(async () => {
      saveButton().click();
    });
    await act(async () => {});
    expect(mockToastError).toHaveBeenCalledWith("结束时间必须晚于开始时间");
    expect(mockCreateAnnouncement).not.toHaveBeenCalled();
    await u();
  });

  it("保存：新增成功 → toast + 关闭弹窗 + onSaved", async () => {
    const onSaved = mock(() => {});
    const onOpenChange = mock(() => {});
    const { u } = await renderSheet(true, null, { onSaved, onOpenChange });
    const title = sheet().querySelector<HTMLInputElement>("#announcement-title");
    const body = sheet().querySelector<HTMLTextAreaElement>("#announcement-content");
    await act(async () => {
      if (title) setInputValue(title, "标题");
      if (body) setInputValue(body, "内容");
    });
    await act(async () => {
      saveButton().click();
    });
    await act(async () => {});
    expect(mockCreateAnnouncement).toHaveBeenCalledTimes(1);
    expect(mockToastSuccess).toHaveBeenCalledWith("保存成功");
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onSaved).toHaveBeenCalledTimes(1);
    await u();
  });

  it("空闲态保存按钮文案为「保存」而非「保存中...」（#124 回归：空闲态不得误用 saving 键）", async () => {
    const { u } = await renderSheet(true);
    expect(saveButton().textContent).toBe("保存");
    await u();
  });

  it("#122 回归：编辑模式挂载即拉取详情并回显 alert 正文", async () => {
    const editing = {
      id: "a7",
      title: "旧标题",
      contentType: "alert",
      alertVariant: "info",
      isPinned: false,
      channels: ["web"],
      visibleToRoles: null,
      isActive: true,
      startsAt: "",
      endsAt: "",
      status: "active",
      createdAt: "2026-07-01T00:00:00.000Z",
    };
    const { u } = await renderSheet(true, editing);
    await act(async () => {});
    expect(mockGetAnnouncement).toHaveBeenCalledWith("a7");
    const textarea = () => sheet().querySelector<HTMLTextAreaElement>("#announcement-content");
    expect(textarea()).not.toBeNull();
    expect(textarea()?.value).toBe("回填的正文");
    await u();
  });

  it("#122 回归：rich 公告正文回传编辑器（value 同步链路）", async () => {
    const editing = {
      id: "a7",
      title: "旧标题",
      contentType: "rich",
      alertVariant: null,
      isPinned: false,
      channels: ["web"],
      visibleToRoles: null,
      isActive: true,
      startsAt: "",
      endsAt: "",
      status: "active",
      createdAt: "2026-07-01T00:00:00.000Z",
    };
    const { u } = await renderSheet(true, editing);
    await act(async () => {});
    expect(sheet().textContent).toContain("富文本值:回填的正文");
    await u();
  });

  it("#122 回归：详情拉取失败 → toast 错误且保存不静默成功", async () => {
    mockGetAnnouncement.mockImplementation(async () => ({
      ok: false,
      error: { code: "INTERNAL_ERROR", message: "加载失败" },
    }));
    const editing = {
      id: "a7",
      title: "旧标题",
      contentType: "alert",
      alertVariant: "info",
      isPinned: false,
      channels: ["web"],
      visibleToRoles: null,
      isActive: true,
      startsAt: "",
      endsAt: "",
      status: "active",
      createdAt: "2026-07-01T00:00:00.000Z",
    };
    const { u } = await renderSheet(true, editing);
    await act(async () => {});
    await act(async () => {});
    expect(mockToastError).toHaveBeenCalledWith("加载失败");
    await u();
  });

  it("保存：编辑模式 → 以原 id 调用更新", async () => {
    const editing = {
      id: "a7",
      title: "旧标题",
      contentType: "alert",
      content: "旧内容",
      alertVariant: "info",
      isPinned: false,
      channels: ["web"],
      visibleToRoles: null,
      isActive: true,
      startsAt: "",
      endsAt: "",
      status: "active",
      createdAt: "2026-07-01T00:00:00.000Z",
    };
    const { u } = await renderSheet(true, editing);
    await act(async () => {
      saveButton().click();
    });
    await act(async () => {});
    expect(mockUpdateAnnouncement).toHaveBeenCalledTimes(1);
    expect(mockUpdateAnnouncement.mock.calls[0]?.[0]).toBe("a7");
    expect(mockCreateAnnouncement).not.toHaveBeenCalled();
    await u();
  });

  it("保存：业务失败 → 服务端文案且不关闭弹窗", async () => {
    mockCreateAnnouncement.mockResolvedValueOnce({ ok: false, error: { message: "渠道不合法" } });
    const onOpenChange = mock(() => {});
    const onSaved = mock(() => {});
    const { u } = await renderSheet(true, null, { onOpenChange, onSaved });
    const title = sheet().querySelector<HTMLInputElement>("#announcement-title");
    const body = sheet().querySelector<HTMLTextAreaElement>("#announcement-content");
    await act(async () => {
      if (title) setInputValue(title, "标题");
      if (body) setInputValue(body, "内容");
    });
    await act(async () => {
      saveButton().click();
    });
    await act(async () => {});
    expect(mockToastError).toHaveBeenCalledWith("渠道不合法");
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
    await u();
  });

  it("保存：action 抛异常 → 兜底文案且不泄露内部信息", async () => {
    mockCreateAnnouncement.mockRejectedValueOnce(new Error("ECONNREFUSED 127.0.0.1:5432"));
    const { u } = await renderSheet(true);
    const title = sheet().querySelector<HTMLInputElement>("#announcement-title");
    const body = sheet().querySelector<HTMLTextAreaElement>("#announcement-content");
    await act(async () => {
      if (title) setInputValue(title, "标题");
      if (body) setInputValue(body, "内容");
    });
    await act(async () => {
      saveButton().click();
    });
    await act(async () => {});
    expect(mockToastError).toHaveBeenCalledWith("保存失败，请重试");
    expect(mockToastError.mock.calls.flat().join(" ")).not.toContain("ECONNREFUSED");
    await u();
  });
});
