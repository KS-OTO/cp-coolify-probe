/// <reference lib="dom" />

/**
 * DetailDrawer / DetailList（详情抽屉原子）。
 *
 * 覆盖：字段分组、label/value 两列网格、空值统一占位、长文本换行、
 * metadata 可滚动 pre、逐字段复制反馈，以及抽屉 Header/Footer 固定与
 * 内容区独立滚动。
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
globalThis.matchMedia ??= (q: string) =>
  ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
    media: q,
    onchange: null,
  }) as MediaQueryList;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const SHARED_DICT: Record<string, string> = {
  "admin-pages.detailDescription": "查看该条记录的完整字段信息",
  "admin-pages.copy": "复制",
  "admin-pages.copied": "已复制",
  "admin-pages.copyFailed": "复制失败",
  "admin-pages.close": "关闭",
};

mock.module("next-intlayer", () => ({
  useIntlayer: () => SHARED_DICT,
}));

const mockToastSuccess = mock((..._args: unknown[]) => {});
const mockToastError = mock((..._args: unknown[]) => {});
mock.module("sonner", () => ({ toast: { success: mockToastSuccess, error: mockToastError } }));

const { DetailDrawer, DetailList } = await import("./detail-drawer");

type Row = {
  id: string;
  email: string | null;
  userAgent: string | null;
  metadata: Record<string, unknown> | null;
};

const ROW: Row = {
  id: "user_01HZX9K2QWERTYUIOPASDFGHJ",
  email: "alice@example.com",
  userAgent: null,
  metadata: { action: "user.update", nested: { role: "admin" } },
};

afterEach(() => {
  // Base UI Portal 挂到 document.body：逐用例清空，避免断言命中上一用例残留
  document.body.innerHTML = "";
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
      act(() => {
        root.unmount();
      });
      document.body.removeChild(container);
    },
  };
}

const GROUPS = [
  {
    title: "账号信息",
    fields: [
      { label: "用户 ID", render: (row: Row) => row.id, kind: "mono" as const },
      { label: "邮箱", render: (row: Row) => row.email },
    ],
  },
  {
    title: "载荷与元信息",
    fields: [
      { label: "User-Agent", render: (row: Row) => row.userAgent },
      {
        label: "元信息",
        render: (row: Row) => row.metadata,
        kind: "pre" as const,
        copyValue: (row: Row) => (row.metadata ? JSON.stringify(row.metadata, null, 2) : null),
      },
    ],
  },
];

describe("DetailDrawer（详情抽屉原子）", () => {
  it("渲染分组标题与 label/value 网格，长文本等宽 + 换行", () => {
    const { unmount } = renderComponent(
      <DetailDrawer<Row> open onOpenChange={() => {}} title="详情" groups={GROUPS} item={ROW} />,
    );

    expect(document.body.textContent).toContain("账号信息");
    expect(document.body.textContent).toContain("载荷与元信息");
    expect(document.body.textContent).toContain("alice@example.com");

    // 每个分组一个 dl；字段行 = label 左列 + value 右列（sm 起两列对齐）
    const rows = Array.from(document.body.querySelectorAll("[data-slot='drawer-content'] dt")).map(
      (dt) => dt.textContent,
    );
    expect(rows).toEqual(["用户 ID", "邮箱", "User-Agent", "元信息"]);
    const monoTail = document.body.querySelector("dd .font-mono");
    expect(monoTail?.className).toContain("break-all");
    expect(monoTail?.className).toContain("whitespace-pre-wrap");
    unmount();
  });

  it("空值统一占位 —（null 字段与空串字段）", () => {
    const { unmount } = renderComponent(
      <DetailDrawer<Row>
        open
        onOpenChange={() => {}}
        title="详情"
        groups={[
          {
            fields: [
              { label: "User-Agent", render: (row) => row.userAgent },
              { label: "邮箱", render: () => "   " },
            ],
          },
        ]}
        item={ROW}
      />,
    );

    const values = Array.from(document.body.querySelectorAll("dd")).map((dd) => dd.textContent?.trim());
    expect(values).toEqual(["—", "—"]);
    unmount();
  });

  it("metadata 用可滚动 pre 渲染 JSON（对象自动格式化）", () => {
    const { unmount } = renderComponent(
      <DetailDrawer<Row> open onOpenChange={() => {}} title="详情" groups={GROUPS} item={ROW} />,
    );

    const pre = document.body.querySelector("pre");
    expect(pre).not.toBeNull();
    expect(pre?.className).toContain("overflow-auto");
    expect(pre?.className).toContain("break-all");
    expect(pre?.textContent).toContain('"action": "user.update"');
    expect(pre?.textContent).toContain('"role": "admin"');
    unmount();
  });

  it("Header/Footer 固定，内容区独立滚动（flex-1 overflow-y-auto）", () => {
    const { unmount } = renderComponent(
      <DetailDrawer<Row> open onOpenChange={() => {}} title="详情" groups={GROUPS} item={ROW} />,
    );

    const header = document.body.querySelector("[data-slot='drawer-header']");
    const footer = document.body.querySelector("[data-slot='drawer-footer']");
    expect(header?.className).toContain("shrink-0");
    expect(footer?.className).toContain("shrink-0");
    const scrollRegion = document.body.querySelector("[data-slot='drawer-header'] + div.flex-1.overflow-y-auto");
    expect(scrollRegion).not.toBeNull();
    unmount();
  });

  it("抽屉含标题/描述语义与底部关闭按钮（无障碍）", () => {
    const { unmount } = renderComponent(
      <DetailDrawer<Row> open onOpenChange={() => {}} title="详情" groups={GROUPS} item={ROW} />,
    );

    const dialog = document.body.querySelector("[role='dialog']");
    expect(dialog?.getAttribute("aria-labelledby")).toBeTruthy();
    expect(dialog?.getAttribute("aria-describedby")).toBeTruthy();
    expect(document.body.querySelector("[data-slot='drawer-description']")?.textContent).toBe(
      "查看该条记录的完整字段信息",
    );
    const closeButton = Array.from(document.body.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === "关闭",
    );
    expect(closeButton).toBeTruthy();
    expect(closeButton?.getAttribute("data-slot")).toBe("drawer-close");
    unmount();
  });

  it("复制按钮以字段标签命名无障碍名称，点击写入剪贴板并提示", async () => {
    const writeText = mock(async (_text: string) => {});
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    const { unmount } = renderComponent(
      <DetailDrawer<Row> open onOpenChange={() => {}} title="详情" groups={GROUPS} item={ROW} />,
    );

    const copyButtons = Array.from(document.body.querySelectorAll<HTMLButtonElement>("dd button"));
    expect(copyButtons.length).toBeGreaterThan(0);
    expect(copyButtons[0].getAttribute("aria-label")).toBe("复制 用户 ID");

    await act(async () => {
      copyButtons[0].dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(writeText).toHaveBeenCalledWith(ROW.id);
    expect(mockToastSuccess).toHaveBeenCalledWith("已复制");
    unmount();
  });

  it("item 为 null 时不渲染字段体", () => {
    const { unmount } = renderComponent(
      <DetailDrawer<Row> open onOpenChange={() => {}} title="详情" groups={GROUPS} item={null} />,
    );
    expect(document.body.querySelector("[data-slot='drawer-content'] dl")).toBeNull();
    expect(document.body.querySelector("[data-slot='drawer-title']")?.textContent).toBe("详情");
    unmount();
  });
});

describe("DetailList（纯字段清单）", () => {
  it("不套抽屉，独立渲染分组与字段", () => {
    const { container, unmount } = renderComponent(<DetailList<Row> groups={GROUPS} item={ROW} />);
    expect(container.textContent).toContain("账号信息");
    expect(container.textContent).toContain("alice@example.com");
    expect(container.querySelector("pre")).not.toBeNull();
    unmount();
  });

  it("支持自定义空值占位", () => {
    const { container, unmount } = renderComponent(
      <DetailList<Row> groups={[{ fields: [{ label: "邮箱", render: () => null }] }]} item={ROW} emptyText="N/A" />,
    );
    expect(container.querySelector("dd")?.textContent).toBe("N/A");
    unmount();
  });
});
