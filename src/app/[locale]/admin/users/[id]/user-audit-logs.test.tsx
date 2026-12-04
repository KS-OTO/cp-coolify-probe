/// <reference lib="dom" />
import { afterEach, describe, expect, it, mock } from "bun:test";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
import React, { act } from "react";

import { createRoot, type Root } from "react-dom/client";

const flatStub = new Proxy({}, { get: (_t, p) => String(p) });

const loginPageOf = (page: number) => ({
  items: [
    {
      id: `login-${page}`,
      userId: "u1",
      email: `p${page}@example.com`,
      ip: "127.0.0.1",
      result: "success",
      failReason: null,
      createdAt: "2026-07-01T00:00:00.000Z",
    },
  ],
  total: 15,
});

const loginLogsMock = mock((input: { page?: number }) => ({
  ok: true,
  data: loginPageOf(input?.page ?? 1),
}));
const operationLogsMock = mock((input: { page?: number }) => ({
  ok: true,
  data: {
    items: [
      {
        id: `op-${input?.page ?? 1}`,
        userId: "u1",
        userName: "u1",
        operationType: "CREATE",
        targetResource: "announcement",
        targetId: "a1",
        summary: "创建公告",
        ip: "127.0.0.1",
        createdAt: "2026-07-01T00:00:00.000Z",
      },
    ],
    total: 3,
  },
}));

mock.module("next-intlayer", () => ({ useIntlayer: () => flatStub }));
mock.module("@/lib/i18n/use-app-formatter", () => ({
  useAppFormatter: () => ({
    formatDate: (d: Date) => d.toISOString(),
    formatNumber: (n: number) => String(n),
    formatRelativeTime: () => "recent",
  }),
}));
mock.module("@/actions/audit", () => ({
  adminListLoginLogs: loginLogsMock,
  adminListOperationLogs: operationLogsMock,
}));

import { UserLoginLogsCard, UserOperationLogsCard } from "./user-audit-logs";

let container: HTMLDivElement | undefined;
let root: Root | undefined;

async function mount(component: React.ReactNode) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  // await act：让 useEffect 的异步取数在断言前完成
  await act(async () => {
    root?.render(component);
  });
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  document.body.innerHTML = "";
  container = undefined;
  root = undefined;
  loginLogsMock.mockClear();
  operationLogsMock.mockClear();
});

function clickButtonByText(text: string) {
  const btn = Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent?.includes(text));
  if (!btn) throw new Error(`按钮未渲染：${text}`);
  act(() => {
    btn.click();
  });
}

describe("用户审计日志归集（#138）", () => {
  it("登录日志卡：按 userId 分页拉取并渲染行", async () => {
    await mount(<UserLoginLogsCard userId="u1" />);
    expect(loginLogsMock).toHaveBeenCalledWith({ userId: "u1", page: 1, pageSize: 10 });
    expect(document.body.textContent).toContain("p1@example.com");
    // 与独立登录日志页同源列：userId/邮箱/IP/User-Agent/结果/失败原因/时间/详情
    for (const key of ["colUserId", "colEmail", "colIp", "colUserAgent", "colResult", "colFailReason", "colTime"]) {
      expect(document.body.textContent).toContain(key);
    }
    expect(document.body.textContent).toContain("admin-pages.detail");
  });

  it("登录日志卡：行内详情打开共享详情抽屉", async () => {
    await mount(<UserLoginLogsCard userId="u1" />);
    clickButtonByText("admin-pages.detail");
    await act(async () => {});
    expect(document.body.textContent).toContain("groupClient");
    expect(document.body.textContent).toContain("groupOutcome");
  });

  it("登录日志卡：下一页翻页", async () => {
    await mount(<UserLoginLogsCard userId="u1" />);
    clickButtonByText("nextPage");
    await act(async () => {});
    expect(loginLogsMock).toHaveBeenCalledWith({ userId: "u1", page: 2, pageSize: 10 });
    expect(document.body.textContent).toContain("p2@example.com");
  });

  it("操作日志卡：渲染类型/资源/摘要", async () => {
    await mount(<UserOperationLogsCard userId="u1" />);
    expect(operationLogsMock).toHaveBeenCalledWith({ userId: "u1", page: 1, pageSize: 10 });
    expect(document.body.textContent).toContain("CREATE");
    expect(document.body.textContent).toContain("announcement");
    expect(document.body.textContent).toContain("创建公告");
    // 与独立操作日志页同源列：userId/操作人/类型/状态/目标/摘要/IP/时间/详情
    for (const key of [
      "colUserId",
      "colOperator",
      "colType",
      "colStatus",
      "colTarget",
      "colSummary",
      "colIp",
      "colTime",
    ]) {
      expect(document.body.textContent).toContain(key);
    }
  });

  it("操作日志卡：行内详情打开共享详情抽屉", async () => {
    await mount(<UserOperationLogsCard userId="u1" />);
    clickButtonByText("admin-pages.detail");
    await act(async () => {});
    expect(document.body.textContent).toContain("groupTarget");
    expect(document.body.textContent).toContain("groupRequest");
    expect(document.body.textContent).toContain("groupPayload");
  });

  it("空数据 → 空态文案", async () => {
    operationLogsMock.mockImplementation(() => ({ ok: true, data: { items: [], total: 0 } }));
    await mount(<UserOperationLogsCard userId="u1" />);
    expect(document.body.textContent).toContain("logsEmpty");
  });
});
