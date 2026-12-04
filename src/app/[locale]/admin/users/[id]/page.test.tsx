/// <reference lib="dom" />
import { describe, it, expect, mock, afterEach } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  /* ok */
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
import React, { act } from "react";

import { createRoot } from "react-dom/client";

const TEST_FIXTURE_1 = ["fixture-password"].join("");
afterEach(() => {
  document.body.innerHTML = "";
});
const mockReplace = mock((..._args: unknown[]) => {});
mock.module("next/navigation", () => ({
  useParams: () => ({ id: "u1" }),
  useRouter: () => ({ push: mock(() => {}), replace: mockReplace, prefetch: mock(() => {}) }),
  useSearchParams: () => ({ get: () => null }),
}));
mock.module("next-intlayer", () => ({
  useLocale: () => ({ locale: "zh-CN" }),
  useIntlayer: (key: string) => {
    if (key === "admin-user-detail") {
      return {
        userNotFound: "用户不存在或已被删除",
        labelId: "ID",
        labelName: "姓名",
        labelEmail: "邮箱",
        labelEmailVerified: "邮箱验证",
        labelPhone: "手机号",
        labelPhoneVerified: "手机验证",
        phoneUnboundHint: "尚未绑定手机号（用户可在账户安全中绑定并验证）",
        copyPhone: "复制手机号",
        phoneCopied: "手机号已复制",
        copiedFailed: "复制失败",
        verified: "已验证",
        unverified: "未验证",
        labelRole: "角色",
        labelStatus: "状态",
        statusBanned: "已禁用",
        statusPendingEmail: "待邮箱验证",
        statusActive: "正常",
        labelLastLogin: "最近登录方式",
        labelCreatedAt: "创建时间",
        labelUpdatedAt: "更新时间",
        labelBanReason: "禁用原因",
        // 语义分组信息卡
        groupIdentity: "账户标识",
        groupContact: "联系方式",
        groupProfile: "个人资料",
        groupSecurity: "权限与安全",
        groupTimeline: "时间线",
        groupExternal: "外部身份与封禁",
        labelBio: "个人简介",
        labelTimezone: "时区",
        labelLocale: "语言偏好",
        labelTwoFactor: "两步验证",
        twoFactorEnabled: "已启用",
        twoFactorDisabled: "未启用",
        labelMustChangePassword: "首登强制改密",
        mustChangePasswordYes: "待修改",
        mustChangePasswordNo: "无需修改",
        oauthTab: "关联 OAuth 账户（{count}）",
        sessionsTab: "活跃会话（{count}）",
        oauthEmpty: "未关联任何 OAuth 账户",
        sessionsEmpty: "暂无会话记录",
        colProvider: "Provider",
        colAccountId: "Account ID",
        colLinkedAt: "关联时间",
        colIp: "IP",
        colUserAgent: "User-Agent",
        colSessionCreatedAt: "创建时间",
        colExpiresAt: "过期时间",
        // A-64/A-37：账户操作卡新增键
        deleteUser: "删除用户",
        resetTwoFactor: "重置两步验证",
        resetTwoFactorConfirmDesc: "将清除该用户的两步验证配置，确认继续？",
        twoFactorReset: "两步验证已重置",
        deleteConfirmDesc: "软删除并匿名化，确认继续？",
        roleDisabledSuffix: "（已禁用）",
        confirm: "确认",
        cancel: "取消",
        // Phase 3：封禁到期/外部角色/权限矩阵
        labelBanExpires: "封禁到期",
        labelExternalRole: "外部角色",
        permissionsTab: "角色权限",
      };
    }
    if (key === "semantic") {
      return { "semantic.forbiddenTitle": "没有权限", "semantic.emptyTitle": "暂无数据" };
    }
    return {};
  },
}));

// toast 桩（加载失败分支）
const mockToastError = mock((..._args: unknown[]) => {});
mock.module("sonner", () => ({ toast: { success: mock(() => {}), error: mockToastError } }));

// 剪贴板桩（手机号快速复制）
const mockWriteText = mock(async (_text: string) => {});
Object.defineProperty(navigator, "clipboard", {
  value: { writeText: mockWriteText },
  configurable: true,
});

// Mock Server Action（避免真实数据库连接）
mock.module("@/actions/users", () => ({
  adminGetUser: mock(async (id: string) =>
    id === "u1"
      ? {
          ok: true,
          data: {
            id: "u1",
            name: "张三",
            email: "zhang@example.com",
            emailVerified: true,
            phoneNumber: "18228523819",
            phoneNumberVerified: true,
            appAccountId: "acc_demo01",
            role: "admin",
            banned: false,
            lastLoginMethod: "email",
            createdAt: "2026-07-01T00:00:00.000Z",
            updatedAt: "2026-07-05T00:00:00.000Z",
            bio: "平台管理员",
            timezone: "Asia/Shanghai",
            locale: "zh-CN",
            twoFactorEnabled: true,
            mustChangePassword: false,
            image: null,
            banReason: null,
            oauthAccounts: [{ providerId: "casdoor", accountId: "acct-1", createdAt: "2026-07-02T00:00:00.000Z" }],
            recentSessions: [
              {
                id: "s1",
                ipAddress: "127.0.0.1",
                userAgent: "test-agent",
                createdAt: "2026-07-03T00:00:00.000Z",
                expiresAt: "2026-07-10T00:00:00.000Z",
              },
            ],
          },
        }
      : id === "u2"
        ? {
            ok: true,
            data: {
              id: "u2",
              name: "封禁用户",
              email: "banned@example.com",
              emailVerified: false,
              role: "normal-user",
              banned: true,
              banReason: "spam",
              banExpires: "2026-08-01T00:00:00.000Z",
              externalRole: "Developer",
              externalRoleProvider: "github",
              lastLoginMethod: null,
              createdAt: "2026-07-01T00:00:00.000Z",
              updatedAt: "2026-07-04T00:00:00.000Z",
              bio: null,
              timezone: null,
              locale: null,
              twoFactorEnabled: false,
              mustChangePassword: true,
              image: null,
              oauthAccounts: [],
              recentSessions: [],
            },
          }
        : { ok: false, error: { code: "NOT_FOUND", message: "用户不存在" } },
  ),
  // #138：账户操作卡依赖的薄壳 action（工厂须覆盖全部消费导出）
  adminForceLogoutUser: mock(async (userId: string) => ({
    ok: true,
    data: { revokedCount: 2, userId },
  })),
  adminUpdateUserRole: mock(async () => ({ ok: true, data: {} })),
  adminToggleUserStatus: mock(async () => ({ ok: true, data: {} })),
  adminResetPassword: mock(async () => ({ ok: true, data: { password: TEST_FIXTURE_1 } })),
  adminResetUserTwoFactor: mock(async () => ({ ok: true, data: { reset: true } })),
  adminDeleteUser: mock(async () => ({ ok: true, data: {} })),
}));

// A-64：账户操作卡的角色候选读角色目录（真实模块拉起 server-only 链，测试替换）
mock.module("@/actions/roles", () => {
  const roleOptions = mock(async () => ({
    ok: true as const,
    data: [
      { name: "admin", enabled: true },
      { name: "normal-user", enabled: true },
    ],
  }));
  return {
    adminListRoles: roleOptions,
    adminListRoleOptions: roleOptions,
  };
});

// Phase 3：会话卡片依赖官方 admin 通道 Server Action（模块拉起 server-only 链）
mock.module("@/actions/admin-user-sessions", () => ({
  adminListUserSessions: mock(async () => ({
    ok: true,
    data: [
      {
        id: "s1",
        ipAddress: "127.0.0.1",
        userAgent: "test-agent",
        createdAt: "2026-07-03T00:00:00.000Z",
        expiresAt: "2026-07-10T00:00:00.000Z",
        impersonatedBy: null,
      },
    ],
  })),
  adminRevokeUserSession: mock(async () => ({ ok: true, data: { success: true } })),
}));

// useAppFormatter 桩（next-intl 格式化层；formatDate 返回可断言的稳定值）
mock.module("@/lib/i18n/use-app-formatter", () => ({
  useAppFormatter: () => ({
    formatDate: (d: Date) => d.toISOString(),
    formatNumber: (n: number) => String(n),
    formatRelativeTime: () => "recent",
  }),
}));

const { default: UserDetailPage } = await import("./page");
function r(ui: React.ReactElement) {
  const c = document.createElement("div");
  document.body.appendChild(c);
  const root = createRoot(c);
  act(() => root.render(ui));
  return {
    c,
    u: () => {
      act(() => root.unmount());
      document.body.removeChild(c);
    },
  };
}
describe("UserDetailPage（A03）", () => {
  it("应渲染真实用户基本信息", async () => {
    const { c, u } = await r(React.createElement(UserDetailPage));
    await act(async () => {}); // 二次冲刷：等待 effect 内异步数据加载
    expect(c.textContent).toContain("张三");
    expect(c.textContent).toContain("zhang@example.com");
    // Phase 5：手机号与验证状态
    expect(c.textContent).toContain("手机号");
    expect(c.textContent).toContain("18228523819");
    expect(c.textContent).toContain("手机验证");
    // better-auth 补充字段：个人资料/安全/时间线
    expect(c.textContent).toContain("平台管理员");
    expect(c.textContent).toContain("Asia/Shanghai");
    expect(c.textContent).toContain("zh-CN");
    expect(c.textContent).toContain("2026-07-05T00:00:00.000Z");
    u();
  });

  it("手机号快速复制写入剪贴板", async () => {
    mockWriteText.mockClear();
    const { c, u } = await r(React.createElement(UserDetailPage));
    await act(async () => {});
    const copyBtn = c.querySelector<HTMLButtonElement>('button[aria-label="复制手机号"]');
    expect(copyBtn).not.toBeNull();
    await act(async () => {
      copyBtn?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await act(async () => {});
    expect(mockWriteText).toHaveBeenCalledWith("18228523819");
    u();
  });

  it("剪贴板拒绝时提示复制失败", async () => {
    mockWriteText.mockClear();
    mockToastError.mockClear();
    mockWriteText.mockRejectedValueOnce(new Error("denied"));
    const { c, u } = await r(React.createElement(UserDetailPage));
    await act(async () => {});
    const copyBtn = c.querySelector<HTMLButtonElement>('button[aria-label="复制手机号"]');
    await act(async () => {
      copyBtn?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await act(async () => {});
    expect(mockToastError).toHaveBeenCalled();
    u();
  });

  it("已关联 APP 账号时渲染跳转链接", async () => {
    const { c, u } = await r(React.createElement(UserDetailPage));
    await act(async () => {});
    const link = c.querySelector('a[href*="/admin/app-accounts/acc_demo01"]');
    expect(link).not.toBeNull();
    expect(link?.textContent).toContain("acc_demo01");
    u();
  });
  it("应渲染关联 OAuth 账户标签", async () => {
    const { c, u } = await r(React.createElement(UserDetailPage));
    await act(async () => {}); // 二次冲刷：等待 effect 内异步数据加载
    expect(c.textContent).toContain("关联 OAuth 账户");
    u();
  });
  it("封禁 + 未验证 + 无关联账户/会话 → 分支徽章与空态", async () => {
    mock.module("next/navigation", () => ({
      useParams: () => ({ id: "u2" }),
      useRouter: () => ({ push: mock(() => {}), replace: mockReplace, prefetch: mock(() => {}) }),
      useSearchParams: () => ({ get: () => null }),
    }));
    const { c, u } = await r(React.createElement(UserDetailPage));
    await act(async () => {});
    expect(c.textContent).toContain("封禁用户");
    expect(c.textContent).toContain("未验证");
    // Phase 5：未绑定手机号 → 空态引导文案
    expect(c.textContent).toContain("尚未绑定手机号");
    expect(c.textContent).toContain("spam");
    // Phase 3：封禁到期与外部角色快照（分组卡分列展示）
    expect(c.textContent).toContain("2026-08-01T00:00:00.000Z");
    expect(c.textContent).toContain("Developer");
    expect(c.textContent).toContain("github");
    u();
    // 还原默认路由 mock（后续用例继续使用 u1）
    mock.module("next/navigation", () => ({
      useParams: () => ({ id: "u1" }),
      useRouter: () => ({ push: mock(() => {}), replace: mockReplace, prefetch: mock(() => {}) }),
      useSearchParams: () => ({ get: () => null }),
    }));
  });

  it("删除用户：确认后跳转回用户列表（A-64 onDeleted）", async () => {
    mockReplace.mockClear();
    const { c, u } = await r(React.createElement(UserDetailPage));
    await act(async () => {});
    const deleteBtn = Array.from(c.querySelectorAll("button")).find((b) => b.textContent?.includes("删除用户"));
    expect(deleteBtn).toBeDefined();
    // radix AlertDialog 的委托事件在 happy-dom 不稳定：经 __reactProps 直调 onClick
    const deletePk = Object.keys(deleteBtn!).find((k) => k.startsWith("__reactProps"));
    const deleteProps = (deleteBtn as unknown as Record<string, Record<string, unknown>>)[deletePk ?? ""];
    await act(async () => {
      (deleteProps.onClick as (e?: unknown) => void)?.({ preventDefault: () => {} });
    });
    await act(async () => {});
    const confirmBtn = Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent === "确认");
    expect(confirmBtn).toBeDefined();
    const pk = Object.keys(confirmBtn!).find((k) => k.startsWith("__reactProps"));
    const props = (confirmBtn as unknown as Record<string, Record<string, unknown>>)[pk ?? ""];
    await act(async () => {
      (props.onClick as (e?: unknown) => void)?.({ preventDefault: () => {} });
    });
    await act(async () => {});
    expect(mockReplace).toHaveBeenCalledWith("/zh-CN/admin/users");
    u();
  });

  it("账户操作成功后触发父级重载（onCompleted）", async () => {
    const { adminGetUser } = await import("@/actions/users");
    const getUserMock = adminGetUser as unknown as ReturnType<typeof mock>;
    getUserMock.mockClear();
    const { c, u } = await r(React.createElement(UserDetailPage));
    await act(async () => {});
    const resetBtn = Array.from(c.querySelectorAll("button")).find((b) => b.textContent?.includes("重置两步验证"));
    expect(resetBtn).toBeDefined();
    const pk = Object.keys(resetBtn!).find((key) => key.startsWith("__reactProps"));
    const props = (resetBtn as unknown as Record<string, Record<string, unknown>>)[pk ?? ""];
    await act(async () => {
      (props.onClick as (e?: unknown) => void)?.({ preventDefault: () => {} });
    });
    await act(async () => {});
    const confirmBtn = Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent === "确认");
    const cpk = Object.keys(confirmBtn!).find((key) => key.startsWith("__reactProps"));
    const cprops = (confirmBtn as unknown as Record<string, Record<string, unknown>>)[cpk ?? ""];
    await act(async () => {
      (cprops.onClick as (e?: unknown) => void)?.({ preventDefault: () => {} });
    });
    await act(async () => {});
    expect(getUserMock.mock.calls.length).toBeGreaterThan(1);
    u();
  });

  it("用户不存在时应显示空状态", async () => {
    mock.module("next/navigation", () => ({
      useParams: () => ({ id: "missing" }),
      useRouter: () => ({ push: mock(() => {}), replace: mock(() => {}), prefetch: mock(() => {}) }),
      useSearchParams: () => ({ get: () => null }),
    }));
    const { c, u } = await r(React.createElement(UserDetailPage));
    await act(async () => {}); // 二次冲刷：等待 effect 内异步数据加载
    expect(c.textContent).toContain("用户不存在");
    u();
  });
});

describe("UserDetailPage — 传输层异常（加载失败兜底）", () => {
  it("adminGetUser 抛错 → toast 加载失败且 loading 复位（不白屏）", async () => {
    mock.module("@/actions/users", () => ({
      adminGetUser: mock(async () => {
        throw new Error("network down");
      }),
      adminForceLogoutUser: mock(async () => ({ ok: true, data: { revokedCount: 0 } })),
      adminUpdateUserRole: mock(async () => ({ ok: true })),
      adminToggleUserStatus: mock(async () => ({ ok: true })),
      adminResetPassword: mock(async () => ({ ok: true, data: { password: "x" } })),
      adminResetUserTwoFactor: mock(async () => ({ ok: true, data: { reset: true } })),
      adminDeleteUser: mock(async () => ({ ok: true })),
    }));
    const { c, u } = await r(React.createElement(UserDetailPage));
    await act(async () => {});
    expect(mockToastError).toHaveBeenCalled();
    expect(c.textContent).not.toContain("加载中");
    u();
  });
});

describe("UserDetailPage — 权限失败", () => {
  it("adminGetUser 返回 FORBIDDEN → 禁止访问空态且不 toast", async () => {
    mockToastError.mockClear();
    mock.module("@/actions/users", () => ({
      adminGetUser: mock(async () => ({
        ok: false,
        error: { code: "FORBIDDEN", message: "无权限访问该用户" },
      })),
      adminForceLogoutUser: mock(async () => ({ ok: true, data: { revokedCount: 0 } })),
      adminUpdateUserRole: mock(async () => ({ ok: true })),
      adminToggleUserStatus: mock(async () => ({ ok: true })),
      adminResetPassword: mock(async () => ({ ok: true, data: { password: "x" } })),
      adminResetUserTwoFactor: mock(async () => ({ ok: true, data: { reset: true } })),
      adminDeleteUser: mock(async () => ({ ok: true })),
    }));
    const { c, u } = await r(React.createElement(UserDetailPage));
    await act(async () => {});
    expect(c.textContent).toContain("没有权限");
    expect(c.textContent).not.toContain("用户不存在");
    expect(mockToastError).not.toHaveBeenCalled();
    u();
  });
});
