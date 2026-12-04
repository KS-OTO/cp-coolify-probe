/// <reference lib="dom" />

/**
 * A14 展示层测试：版本条 / 条目表 / 网络策略折叠 / 设备摘要 / 回执。
 *
 * 断言「数据落到界面」与「版本三联不被合并」两件事；
 * 样式类名不在断言范围内。
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot, type Root } from "react-dom/client";

import type { PolicyDetail, PolicyDetailContent, PolicyEntry, PolicyReceipt } from "./policy-detail-sections";

// next/link 桩：App Router 外渲染真实 Link 会抛错，这里只透出 href
mock.module("next/link", () => ({
  default: (props: { href?: string; children?: React.ReactNode }) =>
    React.createElement("a", { href: String(props.href) }, props.children),
}));

// 桩必须先注册，故组件在桩之后就绪后再动态导入
const { DevicesSection, EntriesSection, NetworkSection, ReceiptsSection, VersionBar } =
  await import("./policy-detail-sections");

/** 字典桩：断言「哪个键被渲染」 */
const content = new Proxy({} as PolicyDetailContent, {
  get: (_target, key: string) => ({ value: key }),
});

/** 格式化器桩 */
const format = {
  formatDate: (value: Date | string | number) => new Date(value).toISOString().slice(0, 10),
  formatNumber: (value: number) => String(value),
  formatRelativeTime: (value: Date | string | number) => new Date(value).toISOString().slice(0, 10),
} as unknown as Parameters<typeof VersionBar>[0]["format"];

const DETAIL = {
  policyId: "pol_demo01",
  accountId: "acc_demo01",
  accountDisplayName: "Alice 王",
  accountEmailMasked: "a***@example.com",
  name: "主策略",
  status: "active",
  policyRevision: 7,
  entriesRevision: 5,
  networkPolicyRevision: 2,
  mergeSpecVersion: "1",
  createdAt: "2026-10-01T00:00:00.000Z",
  updatedAt: "2026-11-20T02:00:00.000Z",
  kindCounts: {
    activeEntries: 4,
    deletedEntries: 1,
    blacklist: 3,
    whitelist: 1,
    fromSource: 2,
  },
  devices: {
    count: 4,
    samples: [
      {
        deviceId: "dev_demo01",
        name: "Alice 的 Mac",
        role: "master",
        status: "active",
        lastSeenAt: "2026-11-20T02:00:00.000Z",
      },
      { deviceId: "dev_demo02", name: "Bob 的 Windows", role: "member", status: "active", lastSeenAt: null },
    ],
  },
} as unknown as PolicyDetail;

const ENTRIES = [
  {
    entryId: "ent_1",
    kind: "blacklist",
    entryType: "domain",
    pattern: "example.com",
    rawPattern: "EXAMPLE.com",
    origin: "user",
    sourceId: null,
    note: null,
    category: null,
    enabled: true,
    deletedAt: null,
    updatedAt: "2026-11-20T02:00:00.000Z",
  },
  {
    entryId: "ent_2",
    kind: "whitelist",
    entryType: "wildcard",
    pattern: "*.bank.example",
    rawPattern: "*.bank.example",
    origin: "source",
    sourceId: "src_adblock",
    note: null,
    category: "finance",
    enabled: false,
    deletedAt: "2026-11-19T00:00:00.000Z",
    updatedAt: "2026-11-19T00:00:00.000Z",
  },
] as unknown as PolicyEntry[];

const RECEIPTS = [
  {
    deviceId: "dev_demo01",
    deviceName: "Alice 的 Mac",
    deviceStatus: "active",
    revision: 7,
    result: "applied",
    errorCode: null,
    appliedAt: "2026-11-20T02:00:00.000Z",
    durationMs: 120,
    conflictCount: 0,
  },
  {
    deviceId: "dev_demo02",
    deviceName: null,
    deviceStatus: null,
    revision: 6,
    result: "rejected",
    errorCode: "EC-82",
    appliedAt: "2026-11-19T02:00:00.000Z",
    durationMs: null,
    conflictCount: 3,
  },
] as unknown as PolicyReceipt[];

let root: Root | null = null;
let host: HTMLDivElement | null = null;

/** 渲染并返回容器 */
function render(node: React.ReactNode): HTMLDivElement {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root!.render(node);
  });
  return host;
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  host = null;
});

describe("A14 展示层", () => {
  it("版本条并列展示三个独立 revision 且链回所属账号", () => {
    const view = render(
      <VersionBar
        detail={DETAIL}
        content={content}
        format={format}
        accountHref="/zh-CN/admin/app-accounts/acc_demo01"
      />,
    );
    const text = view.textContent ?? "";
    expect(text).toContain("7");
    expect(text).toContain("5");
    expect(text).toContain("2");
    expect(view.querySelector('a[href="/zh-CN/admin/app-accounts/acc_demo01"]')).not.toBeNull();
  });

  it("复制按钮把 policyId 写入剪贴板", async () => {
    const copied: string[] = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (value: string) => {
          copied.push(value);
        },
      },
    });
    const view = render(
      <VersionBar
        detail={DETAIL}
        content={content}
        format={format}
        accountHref="/zh-CN/admin/app-accounts/acc_demo01"
      />,
    );
    const button = view.querySelector<HTMLButtonElement>('button[aria-label="copyPolicyId"]');
    expect(button).not.toBeNull();
    await act(async () => {
      button!.click();
    });
    expect(copied).toEqual(["pol_demo01"]);
  });

  it("条目表替换计数占位符，并区分墓碑行与原始输入", () => {
    const view = render(
      <EntriesSection
        entries={ENTRIES}
        counts={DETAIL.kindCounts}
        nextCursor={null}
        busy={false}
        content={content}
        format={format}
        onLoadMore={() => {}}
      />,
    );
    const text = view.textContent ?? "";
    expect(text).toContain("entriesCounts");
    expect(text).not.toContain("{active}");
    expect(text).toContain("EXAMPLE.com");
    expect(text).toContain("src_adbl…");
    expect(text).toContain("finance");
    expect(view.querySelector('[title="src_adblock"]')).not.toBeNull();
    expect(view.querySelector('[title="example.com"]')).not.toBeNull();
    const [firstRow] = Array.from(view.querySelectorAll("tbody tr"));
    expect(firstRow?.textContent).toContain("—");
    expect(text).toContain("2026-11-19");
    expect(text).toContain("entryTypeDomain");
    expect(text).toContain("entryTypeWildcard");
  });

  it("条目为空时给出说明而不是空表", () => {
    const view = render(
      <EntriesSection
        entries={[]}
        counts={DETAIL.kindCounts}
        nextCursor={null}
        busy={false}
        content={content}
        format={format}
        onLoadMore={() => {}}
      />,
    );
    expect(view.querySelector("table")).toBeNull();
    expect(view.textContent).toContain("entriesEmpty");
  });

  it("有下一页时展示加载更多，并在 busy 时禁用", () => {
    const view = render(
      <EntriesSection
        entries={ENTRIES}
        counts={DETAIL.kindCounts}
        nextCursor="cursor_token"
        busy
        content={content}
        format={format}
        onLoadMore={() => {}}
      />,
    );
    const button = Array.from(view.querySelectorAll("button")).find((item) => item.textContent?.includes("loadMore"));
    expect(button?.disabled).toBe(true);
  });

  it("网络策略默认收起，展开后逐键渲染且跳空值", () => {
    const collapsed = render(
      <NetworkSection
        networkPolicy={{ dnsMode: "dot", blockedPorts: [25, 465], skip: null }}
        open={false}
        onToggle={() => {}}
        content={content}
      />,
    );
    expect(collapsed.querySelector("dl")).toBeNull();

    const expanded = render(
      <NetworkSection
        networkPolicy={{ dnsMode: "dot", blockedPorts: [25, 465], skip: null }}
        open
        onToggle={() => {}}
        content={content}
      />,
    );
    const text = expanded.textContent ?? "";
    expect(text).toContain("dnsMode");
    expect(text).toContain("dot");
    expect(text).toContain("[25,465]");
    expect(text).not.toContain("skip");
  });

  it("无网络策略时给出空提示", () => {
    const view = render(<NetworkSection networkPolicy={null} open onToggle={() => {}} content={content} />);
    expect(view.textContent).toContain("networkEmpty");
  });

  it("设备摘要最多 3 行并提示剩余数量", () => {
    const view = render(
      <DevicesSection
        devices={DETAIL.devices}
        content={content}
        format={format}
        viewAllHref="/en/admin/app-accounts/acc_demo01?tab=devices"
      />,
    );
    const text = view.textContent ?? "";
    expect(text).toContain("Alice 的 Mac");
    expect(text).toContain("neverSeen");
    expect(text).toContain("2");
    expect(text).toContain("deviceStatusActive");
    // 「查看全部」与「还有 N 台」同一行，形成从摘要到完整设备列表的路径
    const footer = Array.from(view.querySelectorAll("p")).find((node) => node.textContent?.includes("devicesMore"));
    expect(footer?.querySelector("a")?.getAttribute("href")).toBe("/en/admin/app-accounts/acc_demo01?tab=devices");
  });
  it("回执表按结果给出不同标记并展示错误码与冲突数", () => {
    const view = render(<ReceiptsSection receipts={RECEIPTS} content={content} format={format} />);
    const text = view.textContent ?? "";
    expect(text).toContain("applied");
    expect(text).toContain("rejected");
    expect(text).toContain("EC-82");
    expect(text).toContain("3");
    expect(text).toContain("120 ms");
  });

  it("无回执时给出空提示", () => {
    const view = render(<ReceiptsSection receipts={[]} content={content} format={format} />);
    expect(view.textContent).toContain("receiptsEmpty");
  });
});
