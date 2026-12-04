/// <reference lib="dom" />

/**
 * Admin「用户规则数据」视图测试（issue #110 Part 2）。
 *
 * 覆盖：统计卡/表格渲染、加载失败重试、文件名筛选、预览对话框、
 * 下载（预签名 URL + window.open）、删除确认（输入文件名 → remove → toast + 刷新）、
 * 空列表/筛选空态、加载更多、formatBytes、userId 下钻过滤。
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

const mockStats = mock(async () => ({ files: 3, users: 2, totalBytes: 2048 }));
const mockList = mock(async () => ({ items: [ROW], nextCursor: null }));
const mockPreview = mock(async () => ({ file: ROW, lines: ["alpha", "beta"], truncated: true }));
const mockDownloadUrl = mock(async () => ({ downloadUrl: "https://cdn.example.com/signed?x=1" }));
const mockRemove = mock(async () => ({ id: "f1" }));
const mockToastSuccess = mock(() => {});
const mockToastError = mock(() => {});
const mockWindowOpen = mock(() => {});

/** 列表行 fixture（AdminRuleFileRow 形态，无 objectKey） */
const ROW = {
  id: "f1",
  userId: "u1",
  name: "rules-a.jsonl",
  version: 2,
  sizeBytes: 2048,
  lineCount: 42,
  sha256: "a".repeat(64),
  lastDeviceId: null,
  createdAtIso: "2026-01-01T00:00:00.000Z",
  updatedAtIso: "2026-01-02T00:00:00.000Z",
  userEmail: "u1@example.com",
};

/** intlayer .value 访问节点桩 */
const v = (s: string) => ({ value: s });

mock.module("@/lib/i18n/use-app-formatter", () => ({
  useAppFormatter: () => ({
    formatDate: (value: Date) => value.toISOString(),
  }),
}));

mock.module("@/lib/api/client", () => ({
  client: {
    ruleDataAdmin: {
      stats: mockStats,
      list: mockList,
      preview: mockPreview,
      downloadUrl: mockDownloadUrl,
      remove: mockRemove,
    },
  },
}));
/** 字典桩必须是稳定引用：真实 useIntlayer 按缓存返回同一对象，
 *  每次返回新对象会让依赖 content 的 load 回调每渲染重建 → effect 死循环。 */
const RULE_DATA_DICT = {
  title: v("用户规则数据"),
  statFiles: v("文件总数"),
  statUsers: v("涉及用户数"),
  statBytes: v("总占用大小"),
  filterNameLabel: v("按文件名搜索"),
  colName: v("文件名"),
  colUser: v("用户"),
  colSize: v("大小"),
  colVersion: v("版本"),
  colLines: v("行数"),
  colUpdatedAt: v("更新时间"),
  colActions: v("操作"),
  actionPreview: v("预览"),
  actionDownload: v("下载"),
  // 注意：actionRemove 在确认对话框按钮中被直接作为 React 子节点渲染，
  // 桩必须是字符串；触发按钮改用 text-destructive 类定位。
  actionRemove: v("删除"),
  empty: v("暂无规则文件"),
  emptyFiltered: v("无匹配结果"),
  loadMore: v("加载更多"),
  retry: v("重试"),
  errorLoad: v("加载失败"),
  errorDownload: v("下载失败"),
  errorPreview: v("预览失败"),
  errorRemove: v("删除失败"),
  previewTruncated: v("仅预览前 50 行"),
  removeTitle: v("删除规则文件"),
  removeHint: v("此操作不可恢复。输入文件名以确认删除：{name}"),
  removeInputLabel: v("文件名确认"),
  cancel: v("取消"),
  toastRemoved: v("已删除"),
};

mock.module("sonner", () => ({ toast: { success: mockToastSuccess, error: mockToastError } }));
mock.module("next-intlayer", () => ({
  useIntlayer: (key: string) => {
    if (key === "rule-data-admin") {
      return RULE_DATA_DICT;
    }
    if (key === "semantic") {
      return {
        "semantic.loading": "加载中...",
        "semantic.retry": "重试",
        "semantic.forbiddenTitle": "暂无权限",
      };
    }
    if (key === "admin-pages") {
      return { "admin-pages.cancel": "取消", "admin-pages.deleting": "删除中..." };
    }
    return {};
  },
}));

// 动态导入例外：mock.module 必须先于被测模块加载注册，静态导入无法满足该顺序。
const { RuleDataView } = await import("./admin-view");
const { formatBytes } = await import("./admin-view-sections");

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

/** 在 Radix Dialog / AlertDialog portal 内按文本找按钮 */
function findDialogButton(text: string): HTMLButtonElement {
  const dialogs = Array.from(document.body.querySelectorAll('[role="dialog"],[role="alertdialog"]'));
  for (const dialog of dialogs) {
    const btn = Array.from(dialog.querySelectorAll("button")).find((b) => b.textContent?.includes(text));
    if (btn) return btn as HTMLButtonElement;
  }
  throw new Error(`dialog button not found: ${text}`);
}

/** 删除触发按钮（行内唯一 text-destructive 按钮；aria-label 由 .value 桩不可用） */
function findRemoveTrigger(root: ParentNode): HTMLButtonElement {
  const btn = root.querySelector("button.text-destructive");
  expect(btn).toBeTruthy();
  return btn as HTMLButtonElement;
}

function findByAriaLabel(root: ParentNode, label: string): HTMLElement {
  const el = root.querySelector(`[aria-label="${label}"]`);
  expect(el).toBeTruthy();
  return el as HTMLElement;
}

/** 等待 effect 内异步数据加载冲刷 */
const flush = () => act(async () => {});

beforeEach(() => {
  mockStats.mockReset();
  mockList.mockReset();
  mockPreview.mockReset();
  mockDownloadUrl.mockReset();
  mockRemove.mockReset();
  mockToastSuccess.mockReset();
  mockToastError.mockReset();
  mockWindowOpen.mockReset();
  mockStats.mockResolvedValue({ files: 3, users: 2, totalBytes: 2048 });
  mockList.mockResolvedValue({ items: [ROW], nextCursor: null });
  mockPreview.mockResolvedValue({ file: ROW, lines: ["alpha", "beta"], truncated: true });
  mockDownloadUrl.mockResolvedValue({ downloadUrl: "https://cdn.example.com/signed?x=1" });
  mockRemove.mockResolvedValue({ id: "f1" });
  globalThis.open = mockWindowOpen as typeof window.open;
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("formatBytes", () => {
  it("小于 1KB 显示原始字节", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1023)).toBe("1023 B");
  });

  it("KB 区间保留两位小数", () => {
    expect(formatBytes(1024)).toBe("1.00 KB");
    expect(formatBytes(2048)).toBe("2.00 KB");
  });

  it("MB 区间换算并保留两位小数", () => {
    expect(formatBytes(1024 * 1024)).toBe("1.00 MB");
    expect(formatBytes(3 * 1024 * 1024 + 512 * 1024)).toBe("3.50 MB");
  });
});

describe("RuleDataView", () => {
  it("首次渲染显示加载骨架，随后渲染统计卡与表格行", async () => {
    const { container, unmount } = renderComponent(React.createElement(RuleDataView));
    expect(container.textContent).toContain("加载中...");
    await flush();
    expect(mockStats).toHaveBeenCalledTimes(1);
    expect(mockList).toHaveBeenCalledWith({ limit: 20 }, expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(container.textContent).toContain("文件总数");
    expect(container.textContent).toContain("涉及用户数");
    expect(container.textContent).toContain("总占用大小");
    // 3 张统计卡
    expect(container.querySelectorAll("[data-slot='card']")).toHaveLength(3);
    expect(container.textContent).toContain("rules-a.jsonl");
    expect(container.textContent).toContain("u1@example.com");
    expect(container.textContent).toContain("2.00 KB");
    expect(container.textContent).toContain("v2");
    expect(container.textContent).toContain("42");
    unmount();
  });

  it("stats/list 失败时透传服务端 message，点击重试重新加载", async () => {
    mockList.mockRejectedValueOnce(new Error("权限不足"));
    const { container, unmount } = renderComponent(React.createElement(RuleDataView));
    await flush();
    expect(container.querySelector("[role='alert']")).not.toBeNull();
    // 诊断性：服务端模糊化文案原样呈现（线上排查依赖），而非笼统「加载失败」
    expect(container.textContent).toContain("权限不足");
    expect(mockStats).toHaveBeenCalledTimes(1);
    await act(async () => {
      findButton(container, "重试").click();
    });
    await flush();
    // 重试：stats 与 list 再次调用
    expect(mockStats).toHaveBeenCalledTimes(2);
    expect(mockList).toHaveBeenCalledTimes(2);
    expect(container.querySelector("[role='alert']")).toBeNull();
    unmount();
  });

  it("错误无 message（非 Error 抛出物）→ 回退字典「加载失败」", async () => {
    mockStats.mockRejectedValueOnce("plain-string-failure");
    const { container, unmount } = renderComponent(React.createElement(RuleDataView));
    await flush();
    expect(container.querySelector("[role='alert']")).not.toBeNull();
    expect(container.textContent).toContain("加载失败");
    unmount();
  });

  it("加载抛 FORBIDDEN → 禁止访问空态（不弹错误条、不提供重试）", async () => {
    mockStats.mockRejectedValueOnce(Object.assign(new Error("权限不足"), { code: "FORBIDDEN" }));
    const { container, unmount } = renderComponent(React.createElement(RuleDataView));
    await flush();
    expect(container.textContent).toContain("暂无权限");
    expect(container.querySelector("[role='alert']")).toBeNull();
    unmount();
  });

  it("输入文件名筛选后触发重新 list（携带 name）", async () => {
    const { container, unmount } = renderComponent(React.createElement(RuleDataView));
    await flush();
    expect(mockList).toHaveBeenCalledTimes(1);
    const input = findByAriaLabel(container, "按文件名搜索") as HTMLInputElement;
    await act(async () => {
      setInputValue(input, "rules-a");
    });
    await flush();
    expect(mockList).toHaveBeenCalledTimes(2);
    expect(mockList).toHaveBeenLastCalledWith(
      { limit: 20, name: "rules-a" },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    unmount();
  });

  it("userId 下钻时 list 携带 userId（服务端强校验过滤）", async () => {
    const { unmount } = renderComponent(React.createElement(RuleDataView, { userId: "u9" }));
    await flush();
    expect(mockList).toHaveBeenCalledWith(
      { limit: 20, userId: "u9" },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    unmount();
  });

  it("点击预览调用 preview 并渲染对话框内容（行号 + 截断提示 + sha 前缀）", async () => {
    const { container, unmount } = renderComponent(React.createElement(RuleDataView));
    await flush();
    await act(async () => {
      findByAriaLabel(container, "预览").click();
    });
    await flush();
    expect(mockPreview).toHaveBeenCalledWith({ id: "f1" });
    expect(document.body.textContent).toContain("rules-a.jsonl");
    expect(document.body.textContent).toContain("1 | alpha");
    expect(document.body.textContent).toContain("2 | beta");
    expect(document.body.textContent).toContain("a".repeat(12));
    unmount();
  });

  it("预览失败时 toast 错误且不打开对话框", async () => {
    mockPreview.mockRejectedValueOnce(new Error("boom"));
    const { container, unmount } = renderComponent(React.createElement(RuleDataView));
    await flush();
    await act(async () => {
      findByAriaLabel(container, "预览").click();
    });
    await flush();
    expect(mockToastError).toHaveBeenCalledWith("预览失败");
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    unmount();
  });

  it("点击下载取预签名 URL 并触发 window.open", async () => {
    const { container, unmount } = renderComponent(React.createElement(RuleDataView));
    await flush();
    await act(async () => {
      findByAriaLabel(container, "下载").click();
    });
    await flush();
    expect(mockDownloadUrl).toHaveBeenCalledWith({ id: "f1" });
    expect(mockWindowOpen).toHaveBeenCalledWith("https://cdn.example.com/signed?x=1", "_blank", "noopener,noreferrer");
    unmount();
  });

  it("下载失败时 toast 错误", async () => {
    mockDownloadUrl.mockRejectedValueOnce(new Error("boom"));
    const { container, unmount } = renderComponent(React.createElement(RuleDataView));
    await flush();
    await act(async () => {
      findByAriaLabel(container, "下载").click();
    });
    await flush();
    expect(mockToastError).toHaveBeenCalledWith("下载失败");
    expect(mockWindowOpen).not.toHaveBeenCalled();
    unmount();
  });

  it("删除：对话框出现 → 输入文件名匹配后确认可用 → remove + toast + 刷新", async () => {
    const { container, unmount } = renderComponent(React.createElement(RuleDataView));
    await flush();
    await act(async () => {
      findRemoveTrigger(container).click();
    });
    console.log("BODY:", document.body.textContent);
    expect(document.body.textContent).toContain("删除规则文件");
    expect(document.body.textContent).toContain("此操作不可恢复。输入文件名以确认删除：rules-a.jsonl");

    const confirmBtn = findDialogButton("删除");
    expect(confirmBtn.disabled).toBe(true);

    const input = document.body.querySelector('input[aria-label="文件名确认"]') as HTMLInputElement;
    expect(input).toBeTruthy();

    // 错误文件名 → 仍禁用
    await act(async () => {
      setInputValue(input, "rules-b.jsonl");
    });
    expect(findDialogButton("删除").disabled).toBe(true);

    // 正确文件名 → 可确认
    await act(async () => {
      setInputValue(input, "rules-a.jsonl");
    });
    expect(findDialogButton("删除").disabled).toBe(false);
    await act(async () => {
      findDialogButton("删除").click();
    });
    await flush();
    expect(mockRemove).toHaveBeenCalledWith({ id: "f1" });
    expect(mockToastSuccess).toHaveBeenCalledWith("已删除");
    // 删除成功后重新加载列表
    expect(mockList).toHaveBeenCalledTimes(2);
    // 对话框关闭
    expect(document.body.textContent).not.toContain("此操作不可恢复。");
    unmount();
  });

  it("删除失败时 toast 后端错误消息", async () => {
    mockRemove.mockRejectedValueOnce(new Error("NAME_TAKEN"));
    const { container, unmount } = renderComponent(React.createElement(RuleDataView));
    await flush();
    await act(async () => {
      findRemoveTrigger(container).click();
    });
    const input = document.body.querySelector('input[aria-label="文件名确认"]') as HTMLInputElement;
    await act(async () => {
      setInputValue(input, "rules-a.jsonl");
    });
    await act(async () => {
      findDialogButton("删除").click();
    });
    await flush();
    expect(mockToastError).toHaveBeenCalledWith("NAME_TAKEN");
    expect(mockToastSuccess).not.toHaveBeenCalled();
    unmount();
  });

  it("删除确认对话框可取消关闭", async () => {
    const { container, unmount } = renderComponent(React.createElement(RuleDataView));
    await flush();
    await act(async () => {
      findRemoveTrigger(container).click();
    });
    expect(document.body.textContent).toContain("删除规则文件");
    await act(async () => {
      findDialogButton("取消").click();
    });
    expect(document.body.textContent).not.toContain("此操作不可恢复。");
    expect(mockRemove).not.toHaveBeenCalled();
    unmount();
  });

  it("预览对话框可通过关闭按钮关闭（onOpenChange false 分支）", async () => {
    const { container, unmount } = renderComponent(React.createElement(RuleDataView));
    await flush();
    await act(async () => {
      findByAriaLabel(container, "预览").click();
    });
    await flush();
    const closeBtn = document.body.querySelector('[role="dialog"] [data-slot="dialog-close"]');
    expect(closeBtn).toBeTruthy();
    await act(async () => {
      (closeBtn as HTMLButtonElement).click();
    });
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    expect(document.body.textContent).not.toContain("1 | alpha");
    unmount();
  });

  it("删除确认对话框可通过取消按钮关闭", async () => {
    const { container, unmount } = renderComponent(React.createElement(RuleDataView));
    await flush();
    await act(async () => {
      findRemoveTrigger(container).click();
    });
    expect(document.body.textContent).toContain("删除规则文件");
    const cancelBtn = findDialogButton("取消");
    await act(async () => {
      cancelBtn.click();
    });
    expect(document.body.textContent).not.toContain("删除规则文件");
    expect(mockRemove).not.toHaveBeenCalled();
    unmount();
  });

  it("列表为空显示空态文案", async () => {
    mockList.mockResolvedValue({ items: [], nextCursor: null });
    const { container, unmount } = renderComponent(React.createElement(RuleDataView));
    await flush();
    expect(container.textContent).toContain("暂无规则文件");
    unmount();
  });

  it("筛选后无结果显示筛选空态文案", async () => {
    mockList.mockResolvedValueOnce({ items: [ROW], nextCursor: null }).mockResolvedValueOnce({
      items: [],
      nextCursor: null,
    });
    const { container, unmount } = renderComponent(React.createElement(RuleDataView));
    await flush();
    const input = findByAriaLabel(container, "按文件名搜索") as HTMLInputElement;
    await act(async () => {
      setInputValue(input, "zzz");
    });
    await flush();
    expect(container.textContent).toContain("无匹配结果");
    unmount();
  });

  it("nextCursor 非空时显示加载更多并可再次加载", async () => {
    mockList
      .mockResolvedValueOnce({ items: [ROW], nextCursor: "c1" })
      .mockResolvedValueOnce({ items: [ROW], nextCursor: null });
    const { container, unmount } = renderComponent(React.createElement(RuleDataView));
    await flush();
    expect(container.textContent).toContain("加载更多");
    await act(async () => {
      findButton(container, "加载更多").click();
    });
    await flush();
    expect(mockList).toHaveBeenCalledTimes(2);
    expect(container.textContent).not.toContain("加载更多");
    unmount();
  });
});
