/// <reference lib="dom" />

/**
 * useUsersList 数据层 hook 测试。
 *
 * 用户故事：作为平台管理员，我需要筛选 / 搜索 / 分页可刷新保持、可深链分享，
 * 列表请求按筛选条件传参、失败可见、快速搜索时旧响应不得覆盖新数据，
 * 并能导出当前页用户为 CSV。
 */
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

import type { UserItem } from "./user-table";

// ---------------------------------------------------------------------------
// 模块桩：mock.module 必须先于被测模块加载
// ---------------------------------------------------------------------------
const mockReplace = mock((..._args: unknown[]) => {});
const mockPush = mock((..._args: unknown[]) => {});
const mockRefresh = mock((..._args: unknown[]) => {});
let mockSearchParams = new URLSearchParams("");

mock.module("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, refresh: mockRefresh }),
  useSearchParams: () => mockSearchParams,
}));

const mockToastSuccess = mock((..._args: unknown[]) => {});
const mockToastError = mock((..._args: unknown[]) => {});

mock.module("sonner", () => ({
  toast: { success: mockToastSuccess, error: mockToastError },
}));

const mockGetLocalizedUrl = mock((path: string, locale: string) => `/${locale}${path}`);

mock.module("intlayer", () => ({ getLocalizedUrl: mockGetLocalizedUrl }));

const USERS_DICT = {
  optionLoginEmail: "邮箱密码",
  exportEmpty: "当前页无数据可导出",
  exportCsvDone: "已导出 {count} 条用户数据",
  colName: "用户名",
  colEmail: "邮箱",
  colPhone: "手机号",
  phoneVerified: "已验证",
  colRole: "角色",
  colStatus: "状态",
  colCreatedAt: "创建时间",
};

const SHARED_DICT = { "admin-pages.queryFailed": "查询失败" };

mock.module("next-intlayer", () => ({
  useLocale: () => ({ locale: "zh-CN" }),
  useIntlayer: (key: string) => {
    if (key === "admin-users") return USERS_DICT;
    if (key === "admin-pages") return SHARED_DICT;
    return {};
  },
}));

type ActionResult = { ok: boolean; data?: unknown; error?: { message?: string } | null };

const mockListUsers = mock(async (..._args: unknown[]): Promise<ActionResult> => ({
  ok: true,
  data: { items: [], total: 0 },
}));
const mockListRoles = mock(async (..._args: unknown[]): Promise<ActionResult> => ({ ok: true, data: [] }));
const mockListProviders = mock(async (..._args: unknown[]): Promise<ActionResult> => ({ ok: true, data: [] }));

mock.module("@/actions/users", () => ({ adminListUsers: mockListUsers }));
mock.module("@/actions/roles", () => ({
  adminListRoles: mockListRoles,
  adminListRoleOptions: mockListRoles,
}));
mock.module("@/actions/oauth-providers", () => ({
  adminListOAuthProviders: mockListProviders,
}));

mock.module("@/lib/i18n/use-app-formatter", () => ({
  useAppFormatter: () => ({
    formatDate: (d: Date) => d.toISOString(),
    formatNumber: (n: number) => String(n),
    formatRelativeTime: () => "recent",
  }),
}));

const mockDownloadCsv = mock((..._args: unknown[]) => {});
const mockToCsv = mock((rows: Array<Array<string | number | null | undefined>>) =>
  rows.map((row) => row.map((cell) => String(cell ?? "")).join("|")).join("\n"),
);

mock.module("@/lib/utils/csv", () => ({
  downloadCsv: mockDownloadCsv,
  toCsv: mockToCsv,
}));

// 测试需在静态 import 前安装模块桩，故动态 import（Bun mock.module 语义要求）
const { useUsersList } = await import("./use-users-list");

// ---------------------------------------------------------------------------
// 夹具与渲染辅助
// ---------------------------------------------------------------------------
function makeUser(overrides: Partial<UserItem> = {}): UserItem {
  return {
    id: "u-1",
    name: "Alice",
    email: "alice@example.com",
    phoneNumber: "13800000000",
    phoneNumberVerified: true,
    role: "normal-user",
    banned: false,
    createdAt: "2026-01-02T03:04:05.000Z",
    lastLoginMethod: "email",
    mustChangePassword: false,
    ...overrides,
  };
}

function deferred<T>() {
  return Promise.withResolvers<T>();
}

async function settle(times = 3) {
  for (let i = 0; i < times; i += 1) await act(async () => {});
}

type HookResult = ReturnType<typeof useUsersList>;

async function renderUsersList() {
  let latest!: HookResult;
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);

  function Probe() {
    latest = useUsersList();
    return null;
  }

  await act(async () => {
    root.render(React.createElement(Probe));
  });
  await settle();

  return {
    get result() {
      return latest;
    },
    unmount() {
      act(() => root.unmount());
      document.body.removeChild(container);
    },
  };
}

beforeEach(() => {
  mockSearchParams = new URLSearchParams("");
  mockListUsers.mockReset();
  mockListUsers.mockResolvedValue({ ok: true, data: { items: [makeUser()], total: 1 } });
  mockListRoles.mockReset();
  mockListRoles.mockResolvedValue({ ok: true, data: [{ name: "admin", enabled: true }] });
  mockListProviders.mockReset();
  mockListProviders.mockResolvedValue({
    ok: true,
    data: [{ providerId: "casdoor", name: "Casdoor" }],
  });
  mockReplace.mockClear();
  mockPush.mockClear();
  mockRefresh.mockClear();
  mockToastSuccess.mockClear();
  mockToastError.mockClear();
  mockDownloadCsv.mockClear();
  mockToCsv.mockClear();
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("useUsersList 初始加载", () => {
  it("默认筛选下请求第 1 页 20 条，且不传 keyword / banned 等空条件", async () => {
    const hook = await renderUsersList();

    expect(hook.result.loading).toBe(false);
    expect(hook.result.error).toBeNull();
    expect(hook.result.users.map((u) => u.id)).toEqual(["u-1"]);
    expect(hook.result.total).toBe(1);
    expect(hook.result.filters.page).toBe(1);

    const args = mockListUsers.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(args.page).toBe(1);
    expect(args.pageSize).toBe(20);
    expect(args.sortBy).toBe("createdAt");
    expect(args.sortDirection).toBe("desc");
    expect("keyword" in args).toBe(false);
    expect("banned" in args).toBe(false);
    expect("phoneBound" in args).toBe(false);
    expect("phoneVerified" in args).toBe(false);
    hook.unmount();
  });

  it("加载角色目录作为角色候选", async () => {
    mockListRoles.mockResolvedValue({
      ok: true,
      data: [
        { name: "admin", enabled: true },
        { name: "auditor", enabled: false },
      ],
    });

    const hook = await renderUsersList();

    expect(hook.result.roleOptions.map((r) => r.name)).toEqual(["admin", "auditor"]);
    hook.unmount();
  });

  it("登录方式候选 = email + provider 表（过滤非字符串 providerId，名称缺失回退 id）", async () => {
    mockListProviders.mockResolvedValue({
      ok: true,
      data: [{ providerId: "casdoor", name: "Casdoor" }, { providerId: "github" }, { providerId: 42, name: "脏数据" }],
    });

    const hook = await renderUsersList();

    expect(hook.result.loginMethodOptions).toEqual([
      { id: "email", label: "邮箱密码" },
      { id: "casdoor", label: "Casdoor" },
      { id: "github", label: "github" },
    ]);
    hook.unmount();
  });
});

describe("useUsersList URL → 请求参数映射", () => {
  it("深链筛选解析为 action 契约参数（keyword / banned / phone 布尔化）", async () => {
    mockSearchParams = new URLSearchParams(
      "page=2&search=%20alice%20&role=user&loginMethod=casdoor&status=banned&phoneBound=unbound&phoneVerified=verified",
    );

    const hook = await renderUsersList();

    const args = mockListUsers.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(args).toMatchObject({
      page: 2,
      pageSize: 20,
      keyword: "alice",
      role: "normal-user",
      loginMethod: "casdoor",
      banned: true,
      phoneBound: false,
      phoneVerified: true,
    });
    expect(hook.result.filters.searchDraft).toBe(" alice ");
    hook.unmount();
  });
});

describe("useUsersList 错误态", () => {
  it("action 返回失败时展示服务端 message", async () => {
    mockListUsers.mockResolvedValue({ ok: false, error: { message: "无权限访问" } });

    const hook = await renderUsersList();

    expect(hook.result.error).toBe("无权限访问");
    expect(hook.result.loading).toBe(false);
    expect(hook.result.users).toEqual([]);
    hook.unmount();
  });

  it("失败且服务端无 message 时回退公共查询失败文案", async () => {
    mockListUsers.mockResolvedValue({ ok: false, error: null });

    const hook = await renderUsersList();

    expect(hook.result.error).toBe("查询失败");
    hook.unmount();
  });

  it("传输异常收敛为错误态并结束 loading（不会永久转圈）", async () => {
    mockListUsers.mockRejectedValue(new Error("network down"));

    const hook = await renderUsersList();

    expect(hook.result.error).toBe("查询失败");
    expect(hook.result.loading).toBe(false);
    hook.unmount();
  });
});

describe("useUsersList 筛选与翻页写回 URL", () => {
  it("提交搜索：trim 后回到第 1 页、写回 URL 并重新请求", async () => {
    const hook = await renderUsersList();

    act(() => hook.result.setSearchDraft("  bob  "));
    await act(async () => hook.result.handleSearchSubmit());
    await settle();

    expect(hook.result.filters.search).toBe("bob");
    // 搜索值 trim 后生效；草稿保留用户输入（输入框不回写）
    expect(mockReplace).toHaveBeenCalledWith("/zh-CN/admin/users?search=bob", { scroll: false });

    const lastArgs = mockListUsers.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(lastArgs.keyword).toBe("bob");
    expect(lastArgs.page).toBe(1);
    hook.unmount();
  });

  it("重置筛选：清空全部维度、回到第 1 页并写回干净 URL", async () => {
    mockSearchParams = new URLSearchParams(
      "page=3&search=alice&role=admin&loginMethod=email&status=banned&kind=app&phoneBound=bound&phoneVerified=verified",
    );
    const hook = await renderUsersList();

    await act(async () => hook.result.handleResetFilters());
    await settle();

    expect(hook.result.filters).toEqual({
      page: 1,
      search: "",
      searchDraft: "",
      role: "all",
      loginMethod: "all",
      status: "all",
      kind: "all",
      devices: "all",
      policy: "all",
      consent: "all",
      createdFrom: "",
      createdTo: "",
      phoneBound: "all",
      phoneVerified: "all",
    });
    expect(mockReplace).toHaveBeenLastCalledWith("/zh-CN/admin/users", { scroll: false });

    const lastArgs = mockListUsers.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(lastArgs.page).toBe(1);
    expect("keyword" in lastArgs).toBe(false);
    expect("banned" in lastArgs).toBe(false);
    hook.unmount();
  });

  it("翻页写回 page 参数并请求对应页", async () => {
    const hook = await renderUsersList();

    await act(async () => hook.result.handlePageChange(3));
    await settle();

    expect(hook.result.filters.page).toBe(3);
    expect(mockReplace).toHaveBeenLastCalledWith("/zh-CN/admin/users?page=3", { scroll: false });
    const lastArgs = mockListUsers.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(lastArgs.page).toBe(3);
    hook.unmount();
  });

  it("快速搜索时旧响应被丢弃，不覆盖新数据", async () => {
    const first = deferred<ActionResult>();
    const second = deferred<ActionResult>();
    mockListUsers.mockReturnValueOnce(first.promise);
    mockListUsers.mockReturnValueOnce(second.promise);

    const hook = await renderUsersList();
    expect(hook.result.users).toEqual([]);

    act(() => hook.result.setSearchDraft("bob"));
    await act(async () => hook.result.handleSearchSubmit());
    await settle();

    second.resolve({
      ok: true,
      data: { items: [makeUser({ id: "new", name: "New" })], total: 1 },
    });
    await settle();
    expect(hook.result.users.map((u) => u.id)).toEqual(["new"]);

    first.resolve({ ok: true, data: { items: [makeUser({ id: "old", name: "Old" })], total: 9 } });
    await settle();

    expect(hook.result.users.map((u) => u.id)).toEqual(["new"]);
    expect(hook.result.total).toBe(1);
    hook.unmount();
  });
});

describe("useUsersList CSV 导出", () => {
  it("当前页无用户时提示不可导出且不触发下载", async () => {
    mockListUsers.mockResolvedValue({ ok: true, data: { items: [], total: 0 } });
    const hook = await renderUsersList();

    act(() => hook.result.handleExportCsv());

    expect(mockToastError).toHaveBeenCalledWith("当前页无数据可导出");
    expect(mockDownloadCsv).not.toHaveBeenCalled();
    hook.unmount();
  });

  it("导出当前页：表头顺序、行字段映射与成功提示", async () => {
    mockListUsers.mockResolvedValue({
      ok: true,
      data: {
        items: [
          makeUser(),
          makeUser({
            id: "u-2",
            name: "Bob",
            phoneNumber: null,
            phoneNumberVerified: false,
            role: "admin",
            banned: true,
          }),
        ],
        total: 2,
      },
    });
    const hook = await renderUsersList();

    act(() => hook.result.handleExportCsv());

    expect(mockDownloadCsv).toHaveBeenCalledTimes(1);
    const [filename, csv] = mockDownloadCsv.mock.calls[0] as unknown as [string, string];
    expect(filename).toMatch(/^users-\d{4}-\d{2}-\d{2}\.csv$/);

    const lines = csv.split("\n");
    expect(lines[0]).toBe("用户名|邮箱|手机号|已验证|角色|状态|创建时间");
    expect(lines[1]).toBe("Alice|alice@example.com|13800000000|true|normal-user|active|2026-01-02T03:04:05.000Z");
    expect(lines[2]).toBe("Bob|alice@example.com|||admin|banned|2026-01-02T03:04:05.000Z");
    expect(mockToastSuccess).toHaveBeenCalledWith("已导出 2 条用户数据");
    hook.unmount();
  });
});
