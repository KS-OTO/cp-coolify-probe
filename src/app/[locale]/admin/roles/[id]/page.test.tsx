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
afterEach(() => {
  document.body.innerHTML = "";
});
mock.module("next/navigation", () => ({ useParams: () => ({ id: "r1" }) }));
mock.module("next-intlayer", () => ({
  useIntlayer: (key: string) => {
    if (key === "admin-role-detail") {
      return {
        roleNotFound: "角色不存在或已被删除",
        labelId: "ID",
        labelName: "名称",
        labelDescription: "描述",
        labelCreatedAt: "创建时间",
        permissionsCard: "权限列表（{count}）",
        permissionsSave: "保存",
        permissionsSaving: "保存中…",
        permissionsSaved: "权限已保存",
        permissionsSaveFailed: "保存失败，请重试",
        adminOnlyBadge: "仅管理员生效",
        builtinPermissionsLocked: "内置角色权限由系统固定，不可在此编辑",
        adminOnlyScopesHint: "以下授权动作仅管理员生效，自定义角色不可授予",
        linkedUsersCard: "关联用户（{count}）",
        linkedUsersCardPlain: "关联用户",
        linkedUsersEmpty: "暂无关联用户",
        customRoleHint: "自定义角色为独立 RBAC 体系，未直接关联用户（可在用户列表页为其分配 admin/user 角色）",
        colName: "姓名",
        colEmail: "邮箱",
        colStatus: "状态",
        statusBanned: "已禁用",
        statusActive: "正常",
      };
    }
    if (key === "semantic") {
      return {
        "semantic.emptyTitle": "暂无数据",
        "semantic.emptyDescription": "暂无可用数据，请稍后重试",
        "semantic.noResultTitle": "未找到匹配结果",
        "semantic.noResultDescription": "请尝试调整筛选条件",
        "semantic.forbiddenTitle": "暂无权限",
        "semantic.forbiddenDescription": "请联系管理员开通权限",
        "semantic.errorTitle": "加载失败",
        "semantic.errorDescription": "网络异常，请稍后重试",
        "semantic.loading": "加载中...",
        "semantic.retry": "重试",
        "semantic.statusRunning": "进行中",
        "semantic.statusError": "失败",
        "semantic.statusDisabled": "已禁用",
        "semantic.statusPending": "待处理",
        "semantic.statusSuccess": "成功",
      };
    }
    return {};
  },
}));

// Mock Server Actions（避免触发真实数据库连接）
const PERMISSION_TREE = [
  { key: "users.view", label: "查看用户", group: "users" },
  { key: "users.detail", label: "查看用户详情", group: "users" },
  { key: "roles.view", label: "查看角色", group: "roles" },
];
mock.module("@/actions/roles", () => ({
  adminGetRole: mock(async (id: string) =>
    id === "r1"
      ? {
          ok: true,
          data: {
            id: "r1",
            name: "admin",
            description: "系统管理员",
            permissions: ["users.view", "users.detail"],
            createdAt: "2026-07-01T00:00:00.000Z",
          },
        }
      : { ok: false, error: { code: "NOT_FOUND", message: "角色不存在" } },
  ),
  adminGetPermissionTree: mock(async () => ({ ok: true, data: PERMISSION_TREE })),
  adminUpdateRolePermissions: mock(async () => ({ ok: true, data: { permissions: [] } })),
}));

// useAppFormatter 桩（next-intl 格式化层；formatDate 返回可断言的稳定值）
mock.module("@/lib/i18n/use-app-formatter", () => ({
  useAppFormatter: () => ({
    formatDate: (d: Date) => d.toISOString(),
    formatNumber: (n: number) => String(n),
    formatRelativeTime: () => "recent",
  }),
}));

const { default: RoleDetailPage } = await import("./page");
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
describe("RoleDetailPage（A05）", () => {
  it("应渲染真实角色信息", async () => {
    const { c, u } = await r(React.createElement(RoleDetailPage));
    await act(async () => {}); // 二次冲刷：等待 effect 内异步数据加载
    expect(c.textContent).toContain("admin");
    expect(c.textContent).toContain("系统管理员");
    u();
  });
  it("应渲染可编辑权限树并勾选已有权限", async () => {
    const { c, u } = await r(React.createElement(RoleDetailPage));
    await act(async () => {}); // 二次冲刷：等待 effect 内异步数据加载
    expect(c.querySelector('[data-testid="permission-tree"]')).not.toBeNull();
    expect(c.textContent).toContain("users.view");
    expect(c.textContent).toContain("users.detail");
    expect(c.textContent).toContain("roles.view");
    // 内置角色只读：展示锁定提示而非保存按钮
    expect(c.textContent).toContain("内置角色权限由系统固定");
    expect(c.textContent).not.toContain("保存中");
    u();
  });
  it("角色不存在时应显示空状态", async () => {
    mock.module("next/navigation", () => ({ useParams: () => ({ id: "missing" }) }));
    const { c, u } = await r(React.createElement(RoleDetailPage));
    await act(async () => {}); // 二次冲刷：等待 effect 内异步数据加载
    expect(c.textContent).toContain("角色不存在");
    u();
  });

  it("自定义角色 → 展示权限树、独立 RBAC 提示且不查询关联用户", async () => {
    mock.module("@/actions/roles", () => ({
      adminGetRole: mock(async () => ({
        ok: true,
        data: {
          id: "r2",
          name: "support",
          description: null,
          permissions: [],
          createdAt: "2026-07-01T00:00:00.000Z",
        },
      })),
      adminGetPermissionTree: mock(async () => ({ ok: true, data: PERMISSION_TREE })),
      adminUpdateRolePermissions: mock(async () => ({ ok: true, data: { permissions: [] } })),
    }));
    const listUsers = mock(async () => ({ ok: true, data: { items: [], total: 0 } }));
    mock.module("@/actions/users", () => ({ adminListUsers: listUsers }));
    const { c, u } = await r(React.createElement(RoleDetailPage));
    await act(async () => {}); // 二次冲刷：等待 effect 内异步数据加载
    expect(c.textContent).toContain("support");
    expect(c.querySelector('[data-testid="permission-tree"]')).not.toBeNull();
    expect(c.textContent).toContain("自定义角色为独立 RBAC 体系");
    // 自定义角色可编辑：渲染保存按钮且初始为禁用（未改动）
    const saveButton = [...c.querySelectorAll("button")].find((btn) => btn.textContent === "保存");
    expect(saveButton?.disabled).toBe(true);
    // 自定义角色走独立 RBAC 体系：不触发 adminListUsers
    expect(listUsers).not.toHaveBeenCalled();
    u();
  });

  it("内置角色关联用户 → 表格渲染姓名/邮箱/状态（含禁用与邮箱兜底）", async () => {
    mock.module("@/actions/roles", () => ({
      adminGetRole: mock(async () => ({
        ok: true,
        data: {
          id: "r1",
          name: "admin",
          description: "系统管理员",
          permissions: ["users.view"],
          createdAt: "2026-07-01T00:00:00.000Z",
        },
      })),
      adminGetPermissionTree: mock(async () => ({ ok: true, data: PERMISSION_TREE })),
      adminUpdateRolePermissions: mock(async () => ({ ok: true, data: { permissions: [] } })),
    }));
    mock.module("@/actions/users", () => ({
      adminListUsers: mock(async () => ({
        ok: true,
        data: {
          items: [
            { id: "u1", name: "张三", email: "z@x.com", banned: false },
            { id: "u2", name: "李四", email: null, banned: true },
          ],
          total: 2,
        },
      })),
    }));
    const { c, u } = await r(React.createElement(RoleDetailPage));
    await act(async () => {}); // 二次冲刷：等待 effect 内异步数据加载
    expect(c.textContent).toContain("关联用户（2）");
    expect(c.textContent).toContain("张三");
    expect(c.textContent).toContain("z@x.com");
    expect(c.textContent).toContain("正常");
    expect(c.textContent).toContain("李四");
    expect(c.textContent).toContain("已禁用");
    // 表头渲染
    expect(c.textContent).toContain("姓名");
    expect(c.textContent).toContain("邮箱");
    expect(c.textContent).toContain("状态");
    u();
  });
});

describe("RoleDetailPage — 权限失败", () => {
  it("adminGetRole 返回 FORBIDDEN → 禁止访问空态", async () => {
    mock.module("@/actions/roles", () => ({
      adminGetRole: mock(async () => ({
        ok: false,
        error: { code: "FORBIDDEN", message: "无权限" },
      })),
      adminGetPermissionTree: mock(async () => ({ ok: true, data: PERMISSION_TREE })),
      adminUpdateRolePermissions: mock(async () => ({ ok: true, data: { permissions: [] } })),
    }));
    const { c, u } = await r(React.createElement(RoleDetailPage));
    await act(async () => {});
    expect(c.textContent).toContain("暂无权限");
    expect(c.textContent).not.toContain("角色不存在");
    u();
  });
});
