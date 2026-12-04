/// <reference lib="dom" />
import { afterEach, describe, expect, it, mock } from "bun:test";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
import React, { act } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { createRoot, type Root } from "react-dom/client";

// 嵌套 localization 桩（settings.* 分组）；插件侧用扁平桩
const localizationStub = {
  settings: new Proxy({}, { get: (_t, p) => (typeof p === "symbol" ? "" : String(p)) }),
};
const flatStub = new Proxy({}, { get: (_t, p) => (typeof p === "symbol" ? "" : String(p)) });

/** 构造 n 行 Key fixture（时间递增以便 createdAt 排序语义成立） */
function makeKeys(n: number): Record<string, unknown>[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `k${i}`,
    name: `Key ${i}`,
    start: "otb_ab",
    prefix: "otb_",
    configId: "default",
    referenceId: "u1",
    key: "hashed",
    enabled: true,
    expiresAt: null,
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)),
    updatedAt: new Date(),
    permissions: null,
    metadata: null,
    remaining: null,
    refillInterval: null,
    refillAmount: null,
    lastRefillAt: null,
    rateLimitEnabled: false,
    rateLimitTimeWindow: null,
    rateLimitMax: null,
    requestCount: 0,
    lastRequest: null,
  }));
}

const ALL_KEYS = makeKeys(42);
/** offset ≥ 40 视为越界空页（驱动 109-112 回退分支） */
let forceEmptyPage = false;
const rowsFor = (offset: number) => (forceEmptyPage || offset >= 40 ? [] : ALL_KEYS.slice(offset, offset + 21));

const listSpy = mock((query?: { offset?: number; sortBy?: string; sortDirection?: string }) => query);
mock.module("@better-auth-ui/react", () => ({
  useAuth: () => ({ authClient: { id: "client" }, localization: localizationStub }),
  useAuthPlugin: () => ({
    localization: flatStub,
    pageSize: 20,
    // 子组件 CreateApiKeyDialog 消费：无配置 + 无档位 → 精简渲染
    configurations: [],
    keyExpiration: false,
  }),
}));
mock.module("@better-auth-ui/react/plugins/api-key", () => ({
  // 真实查询形状（offset/sortBy/sortDirection）由组件组装，hook 层透传记录
  useListApiKeys: (
    _client: unknown,
    options?: { query?: { offset?: number; sortBy?: string; sortDirection?: string } },
  ) => {
    const query = options?.query;
    listSpy(query);
    return {
      data: { apiKeys: rowsFor(query?.offset ?? 0), total: ALL_KEYS.length },
      isPending: false,
      isSuccess: true,
    };
  },
}));

mock.module("@/lib/i18n/use-app-formatter", () => ({
  useAppFormatter: () => ({
    formatDate: (value: Date | number, options?: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat("en-US", options).format(value),
    formatNumber: (value: number | bigint, options?: Intl.NumberFormatOptions) =>
      new Intl.NumberFormat("en-US", options).format(value),
    formatRelativeTime: (date: Date | number) => new Date(date).toISOString(),
  }),
}));

import { ApiKeys } from "./api-keys";

let container: HTMLDivElement | undefined;
let root: Root | undefined;

function mount() {
  const qc = new QueryClient();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <QueryClientProvider client={qc}>
        <ApiKeys />
      </QueryClientProvider>,
    );
  });
}

function unmount() {
  act(() => root?.unmount());
  container?.remove();
  document.body.innerHTML = "";
  container = undefined;
  root = undefined;
  forceEmptyPage = false;
  listSpy.mockClear();
}

function buttons(): HTMLButtonElement[] {
  return Array.from(document.body.querySelectorAll("button"));
}

async function clickButton(text: string) {
  const btn = buttons().find((b) => b.textContent?.includes(text));
  if (!btn) throw new Error(`按钮未渲染：${text}`);
  await act(async () => {
    btn.click();
  });
}

async function selectOption(triggerLabel: string, optionText: string) {
  const trigger = document.body.querySelector<HTMLElement>(`[aria-label="${triggerLabel}"]`);
  if (!trigger) throw new Error(`选择器未渲染：${triggerLabel}`);
  act(() => {
    trigger.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  await act(async () => {});
  await act(async () => {});
  const option = Array.from(document.body.querySelectorAll<HTMLElement>('[role="option"]')).find((o) =>
    o.textContent?.includes(optionText),
  );
  if (!option) throw new Error(`未找到下拉选项：${optionText}`);
  act(() => {
    option.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    option.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
    option.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await act(async () => {});
}

/** 期望查询参数序列（offset+排序） */
function lastQuery(): { offset?: number; sortBy?: string; sortDirection?: string } {
  return (listSpy.mock.calls.at(-1)?.[0] ?? {}) as never;
}

afterEach(unmount);

describe("ApiKeys（列表主组件，真实 tanstack table 集成）", () => {
  it("首屏渲染行数据与创建入口", () => {
    mount();
    expect(document.body.textContent).toContain("Key 0");
    expect(buttons().some((b) => b.textContent?.includes("createApiKey"))).toBe(true);
  });

  it("翻页：下一页/上一页驱动 offset 查询（脚部箭头接线）", async () => {
    mount();
    await clickButton("nextPage");
    expect(lastQuery().offset).toBe(20);

    await clickButton("previousPage");
    expect(lastQuery().offset).toBe(0);
  });

  it("排序：选择器切换 → 查询按 name/asc 组装", async () => {
    mount();
    await selectOption("sortBy", "nameAscending");
    expect(lastQuery().sortBy).toBe("name");
    expect(lastQuery().sortDirection).toBe("asc");
  });

  it("越界空页回退：pageIndex>0 且行空 → 自动回退上一页（109-112）", async () => {
    mount();
    await clickButton("nextPage"); // offset 20，有数据
    await clickButton("nextPage"); // offset 40，空页 → effect 回退
    // 回退后最终 offset 回到 20（最后一页有数据的查询）
    const offsets = listSpy.mock.calls.map((c) => (c[0] as { offset?: number })?.offset);
    expect(offsets.at(-1)).toBe(20);
  });
});

describe("ApiKeys（创建入口接线）", () => {
  it("头部创建按钮 → 打开创建对话框（setCreateOpen 接线）", async () => {
    mount();
    await clickButton("createApiKey");
    expect(document.body.querySelector("#api-key-name")).not.toBeNull();
  });

  it("空列表：无结果态创建入口同样打开对话框（onCreatePress 接线）", async () => {
    forceEmptyPage = true;
    mount();
    expect(document.body.textContent).toContain("noApiKeys");
    await clickButton("createApiKey");
    expect(document.body.querySelector("#api-key-name")).not.toBeNull();
  });
});
