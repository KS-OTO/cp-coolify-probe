/**
 * Admin 视图展示子组件测试（StatsCards/FilterBar/ErrorBanner/PreviewDialog/
 * RemoveConfirmDialog/RowActions/RuleDataTable/formatBytes）。
 *
 * 渲染链路：React root + 真 client mock；转义/XSS 与确认交互为验收重点。
 */
/// <reference lib="dom" />
import { describe, it, expect, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  // 已注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
mock.module("@/lib/i18n/use-app-formatter", () => ({
  useAppFormatter: () => ({ formatDate: (value: Date) => value.toISOString() }),
}));
// 共享 ConfirmDialog 从 admin-pages 字典取取消/进行中文案
mock.module("next-intlayer", () => ({
  useIntlayer: (key: string) =>
    key === "admin-pages" ? { "admin-pages.cancel": "取消", "admin-pages.deleting": "删除中..." } : {},
}));

globalThis.matchMedia ??= ((query: string) => ({
  matches: false,
  media: query,
  onchange: null,
  addListener: () => {},
  removeListener: () => {},
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => false,
})) as unknown as MediaQueryList;

import type { ContentView } from "./admin-view-sections";

/** 字典桩（{value} 形态对齐 intlayer 节点；组件渲染 .value） */
const contentStub = {
  title: {
    value: "用户规则数据",
  },
  statFiles: {
    value: "文件总数",
  },
  statUsers: {
    value: "涉及用户数",
  },
  statBytes: {
    value: "总占用大小",
  },
  filterNameLabel: {
    value: "按文件名搜索",
  },
  colName: {
    value: "文件名",
  },
  colUser: {
    value: "用户",
  },
  colSize: {
    value: "大小",
  },
  colVersion: {
    value: "版本",
  },
  colLines: {
    value: "行数",
  },
  colUpdatedAt: {
    value: "更新时间",
  },
  colActions: {
    value: "操作",
  },
  actionPreview: {
    value: "预览",
  },
  actionDownload: {
    value: "下载",
  },
  actionRemove: {
    value: "删除",
  },
  empty: {
    value: "暂无规则文件",
  },
  emptyFiltered: {
    value: "无匹配结果",
  },
  loadMore: {
    value: "加载更多",
  },
  retry: {
    value: "重试",
  },
  errorLoad: {
    value: "加载失败",
  },
  errorDownload: {
    value: "下载失败",
  },
  errorPreview: {
    value: "预览失败",
  },
  errorRemove: {
    value: "删除失败",
  },
  previewTruncated: {
    value: "仅预览前 50 行",
  },
  removeTitle: {
    value: "删除规则文件",
  },
  removeInputLabel: {
    value: "文件名确认",
  },
  cancel: {
    value: "取消",
  },
  toastRemoved: {
    value: "已删除",
  },
  removeHint: {
    value: "输入文件名以确认：{name}",
  },
} as unknown as ContentView;

const FILE = {
  id: "f1",
  userId: "u1",
  userEmail: "u1@example.com",
  name: "rules-a.jsonl",
  version: 2,
  sizeBytes: 2048,
  lineCount: 42,
  sha256: "a".repeat(64),
  lastDeviceId: null,
  createdAtIso: "2026-01-01T00:00:00.000Z",
  updatedAtIso: "2026-01-02T00:00:00.000Z",
};

import {
  ErrorBanner,
  FilterBar,
  PreviewDialog,
  RemoveConfirmDialog,
  RowActions,
  RuleDataTable,
  StatsCards,
  formatBytes,
} from "./admin-view-sections";

/** 同步渲染并返回容器 */
function render(element: React.ReactElement): HTMLElement {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(element);
  });
  (container as HTMLElement & { __root?: unknown }).__root = root;
  return container;
}

describe("formatBytes", () => {
  it("B / KB / MB 三档", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(2048)).toBe("2.00 KB");
    expect(formatBytes(3 * 1024 * 1024)).toBe("3.00 MB");
  });
});

describe("StatsCards", () => {
  it("渲染三张统计卡", () => {
    const c = render(<StatsCards stats={{ files: 3, users: 2, totalBytes: 2048 }} content={contentStub} />);
    expect(c.textContent).toContain("3");
    expect(c.textContent).toContain("2");
    expect(c.textContent).toContain("2.00 KB");
  });
});

describe("ErrorBanner", () => {
  it("渲染错误与重试按钮", () => {
    render(<ErrorBanner error="LOAD_FAILED" content={contentStub} onRetry={() => {}} />);
    expect(document.body.textContent).toContain("LOAD_FAILED");
    expect(document.body.textContent).toContain("重试");
  });
});

describe("FilterBar", () => {
  it("输入触发 onChange", () => {
    let received = "";
    const c = render(<FilterBar value="" content={contentStub} onChange={(v) => (received = v)} />);
    const input = c.querySelector("input")!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setter.call(input, "rules");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(received).toBe("rules");
  });
});

describe("RuleDataTable", () => {
  it("渲染行（文件名/邮箱/版本/行数）", () => {
    const c = render(
      <RuleDataTable
        items={[FILE]}
        busyId={null}
        onPreview={() => {}}
        onDownload={() => {}}
        onRemove={() => {}}
        content={contentStub}
      />,
    );
    expect(c.textContent).toContain("rules-a.jsonl");
    expect(c.textContent).toContain("u1@example.com");
    expect(c.textContent).toContain("v2");
    expect(c.textContent).toContain("42");
  });

  it("空列表 → 空态", () => {
    const c = render(
      <RuleDataTable
        items={[]}
        busyId={null}
        onPreview={() => {}}
        onDownload={() => {}}
        onRemove={() => {}}
        content={contentStub}
      />,
    );
    expect(c.querySelectorAll("tbody tr")).toHaveLength(0);
    expect(c.textContent).toContain("文件名");
  });

  it("XSS：文件名注入 HTML 被转义（textContent 原样呈现）", () => {
    const c = render(
      <RuleDataTable
        items={[{ ...FILE, name: "<img src=x onerror=alert(1)>" }]}
        busyId={null}
        onPreview={() => {}}
        onDownload={() => {}}
        onRemove={() => {}}
        content={contentStub}
      />,
    );
    expect(c.querySelector("img")).toBeNull();
    expect(c.textContent).toContain("<img");
  });
});

describe("PreviewDialog", () => {
  it("渲染前 50 行截断提示与元数据", () => {
    const lines = Array.from({ length: 60 }, (_, i) => `line-${i}`);
    render(
      <PreviewDialog
        preview={{ file: FILE, lines: lines.slice(0, 50), truncated: true }}
        onClose={() => {}}
        content={contentStub}
      />,
    );
    expect(document.body.textContent).toContain("line-0");
    expect(document.body.textContent).toContain("仅预览前 50 行");
  });

  it("XSS：预览行内容转义（script 不执行为元素）", () => {
    render(
      <PreviewDialog
        preview={{ file: FILE, lines: ["<script>alert(1)</script>"], truncated: false }}
        onClose={() => {}}
        content={contentStub}
      />,
    );
    expect(document.body.querySelector("script")).toBeNull();
    expect(document.body.textContent).toContain("<script>");
  });
});

describe("RowActions", () => {
  it("三操作回调触发；busy 时禁用", () => {
    let preview = 0;
    let download = 0;
    let remove = 0;
    const c = render(
      <RowActions
        file={FILE}
        busy={false}
        onPreview={() => preview++}
        onDownload={() => download++}
        onRemove={() => remove++}
        content={contentStub}
      />,
    );
    const buttons = Array.from(c.querySelectorAll("button"));
    buttons[0].click();
    buttons[1].click();
    buttons[2].click();
    expect([preview, download, remove]).toEqual([1, 1, 1]);

    const c2 = render(
      <RowActions
        file={FILE}
        busy={true}
        onPreview={() => {}}
        onDownload={() => {}}
        onRemove={() => {}}
        content={contentStub}
      />,
    );
    for (const b of Array.from(c2.querySelectorAll("button"))) {
      expect(b.disabled).toBe(true);
    }
  });
});

describe("RemoveConfirmDialog", () => {
  /** 所有确认框里的「删除」按钮（按 DOM 顺序；后渲染的排在后面） */
  const confirmButtons = () =>
    Array.from(document.body.querySelectorAll("[role='alertdialog'] button")).filter(
      (button) => button.textContent === "删除",
    ) as HTMLButtonElement[];

  it("输入文件名匹配后确认按钮可用并回调；不匹配禁用", () => {
    let confirmed = 0;
    render(
      <RemoveConfirmDialog
        target={FILE}
        input="wrong"
        busy={false}
        onInputChange={() => {}}
        onCancel={() => {}}
        onConfirm={() => confirmed++}
        content={contentStub}
      />,
    );
    const danger = confirmButtons()[0]!;
    expect(danger.disabled).toBe(true);

    render(
      <RemoveConfirmDialog
        target={FILE}
        input="rules-a.jsonl"
        busy={false}
        onInputChange={() => {}}
        onCancel={() => {}}
        onConfirm={() => confirmed++}
        content={contentStub}
      />,
    );
    const ok = confirmButtons().at(-1)!;
    ok.click();
    expect(confirmed).toBe(1);
  });
});
