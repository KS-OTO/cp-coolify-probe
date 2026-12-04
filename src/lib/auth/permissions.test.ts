/**
 * 权限判定工具测试（契约 §4.3）
 *
 * - admin 恒拥有全部权限点（含 Admin 专属点）
 * - user 仅拥有 USER_GRANTABLE_PERMISSIONS 子集，Admin 专属点一律拒绝
 * - 自定义角色：同步版保守返回 false；异步版查 roles.permissions 表
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

import { CONTRACT_PERMISSION_POINTS } from "./permission-catalog";

mock.module("server-only", () => ({}));

// ─── db mock（异步版查 roles 表）───────────────────

const selectMock = mock();
const chain = { from: mock(() => chain), where: mock(() => chain), limit: mock(() => chain) };
chain.from.mockReturnValue(chain);
chain.where.mockReturnValue(chain);
chain.limit.mockReturnValue(chain);

beforeEach(() => {
  selectMock.mockReset();
  chain.from.mockClear();
  chain.where.mockClear();
  chain.limit.mockClear();
  selectMock.mockReturnValue(chain);
  mock.module("@/db", () => ({ db: { select: selectMock } }));
});

const { ADMIN_ONLY_PERMISSIONS, USER_GRANTABLE_PERMISSIONS, hasPermission, hasPermissionSync, listGrantedPermissions } =
  await import("./permissions");

describe("ADMIN_ONLY_PERMISSIONS（Admin 专属权限点）", () => {
  it("包含契约规定的 Admin 专属权限点", () => {
    expect(ADMIN_ONLY_PERMISSIONS["users.delete"]).toBe(true);
    expect(ADMIN_ONLY_PERMISSIONS["users.force-logout"]).toBe(true);
    expect(ADMIN_ONLY_PERMISSIONS["roles.delete"]).toBe(true);
    expect(ADMIN_ONLY_PERMISSIONS["organizations.delete"]).toBe(true);
    expect(ADMIN_ONLY_PERMISSIONS["oauth.edit"]).toBe(true);
    expect(ADMIN_ONLY_PERMISSIONS["notifications.edit"]).toBe(true);
    expect(ADMIN_ONLY_PERMISSIONS["system.edit"]).toBe(true);
    // P0-1 修复：全部写权限 Admin 专属（防提权）
    expect(ADMIN_ONLY_PERMISSIONS["users.create"]).toBe(true);
    expect(ADMIN_ONLY_PERMISSIONS["users.edit"]).toBe(true);
    expect(ADMIN_ONLY_PERMISSIONS["users.delete"]).toBe(true);
    expect(ADMIN_ONLY_PERMISSIONS["roles.create"]).toBe(true);
    expect(ADMIN_ONLY_PERMISSIONS["roles.edit"]).toBe(true);
    expect(ADMIN_ONLY_PERMISSIONS["organizations.create"]).toBe(true);
    expect(ADMIN_ONLY_PERMISSIONS["organizations.edit"]).toBe(true);
    expect(ADMIN_ONLY_PERMISSIONS["api-keys.revoke"]).toBe(true);
    // 多角色审查 S1 收紧：管理域只读点全部 Admin 专属（防信息泄露）
    expect(ADMIN_ONLY_PERMISSIONS["users.view"]).toBe(true);
    expect(ADMIN_ONLY_PERMISSIONS["users.detail"]).toBe(true);
    expect(ADMIN_ONLY_PERMISSIONS["roles.view"]).toBe(true);
    expect(ADMIN_ONLY_PERMISSIONS["roles.detail"]).toBe(true);
    expect(ADMIN_ONLY_PERMISSIONS["organizations.view"]).toBe(true);
    expect(ADMIN_ONLY_PERMISSIONS["oauth.view"]).toBe(true);
    expect(ADMIN_ONLY_PERMISSIONS["audit.view"]).toBe(true);
    expect(ADMIN_ONLY_PERMISSIONS["api-keys.view"]).toBe(true);
    expect(ADMIN_ONLY_PERMISSIONS["system.view"]).toBe(true);
    expect(ADMIN_ONLY_PERMISSIONS["notifications.view"]).toBe(true);
    expect(ADMIN_ONLY_PERMISSIONS["status.view"]).toBe(true);
  });
});

describe("hasPermissionSync（同步快速路径）", () => {
  it("admin 恒拥有任意权限点（含 Admin 专属）", () => {
    expect(hasPermissionSync("admin", "users.view")).toBe(true);
    expect(hasPermissionSync("admin", "users.delete")).toBe(true);
    expect(hasPermissionSync("admin", "不存在的权限点")).toBe(true);
  });

  it("normal-user 仅拥有 dashboard.view（S1 收紧：管理域只读点拒绝）", () => {
    expect(hasPermissionSync("normal-user", "dashboard.view")).toBe(true);
    expect(hasPermissionSync("normal-user", "users.view")).toBe(false);
    expect(hasPermissionSync("normal-user", "audit.view")).toBe(false);
    expect(hasPermissionSync("normal-user", "status.view")).toBe(false);
  });

  it("normal-user 拒绝 Admin 专属权限点（含全部写权限，P0-1）", () => {
    expect(hasPermissionSync("normal-user", "users.delete")).toBe(false);
    expect(hasPermissionSync("normal-user", "system.edit")).toBe(false);
    expect(hasPermissionSync("normal-user", "users.create")).toBe(false);
    expect(hasPermissionSync("normal-user", "users.edit")).toBe(false);
    expect(hasPermissionSync("normal-user", "api-keys.revoke")).toBe(false);
    expect(hasPermissionSync("normal-user", "roles.create")).toBe(false);
  });

  it("自定义角色同步版保守返回 false", () => {
    expect(hasPermissionSync("editor", "users.view")).toBe(false);
  });

  it("USER_GRANTABLE_PERMISSIONS 不包含 Admin 专属权限点", () => {
    for (const adminOnly of Object.keys(ADMIN_ONLY_PERMISSIONS)) {
      expect(USER_GRANTABLE_PERMISSIONS).not.toContain(adminOnly);
    }
  });
});

describe("hasPermission（异步版本，自定义角色查表）", () => {
  it("admin 恒为 true 且不查库", async () => {
    await expect(hasPermission("admin", "users.delete")).resolves.toBe(true);
    expect(selectMock).not.toHaveBeenCalled();
  });

  it("normal-user 查库校验 enabled（OCR-M1：内置角色禁用即时失效，S1 仅 dashboard.view）", async () => {
    // enabled=true 行 → 放行 dashboard.view
    chain.limit.mockResolvedValueOnce([{ name: "normal-user", enabled: true, permissions: [] }]);
    await expect(hasPermission("normal-user", "dashboard.view")).resolves.toBe(true);

    // 已禁用（enabled=false）→ 一律拒绝（角色禁用即时失效）
    chain.limit.mockResolvedValueOnce([{ name: "normal-user", enabled: false, permissions: [] }]);
    await expect(hasPermission("normal-user", "dashboard.view")).resolves.toBe(false);

    expect(selectMock).toHaveBeenCalled();
  });

  it("自定义角色查询 roles 表 permissions 数组", async () => {
    chain.limit.mockResolvedValueOnce([{ name: "editor", permissions: ["users.view"] }]);
    await expect(hasPermission("editor", "users.view")).resolves.toBe(true);
    expect(selectMock).toHaveBeenCalled();
  });

  it("自定义角色权限点不在数组中 → false", async () => {
    chain.limit.mockResolvedValueOnce([{ name: "editor", permissions: ["users.view"] }]);
    await expect(hasPermission("editor", "users.delete")).resolves.toBe(false);
  });

  it("自定义角色查无结果 → false", async () => {
    chain.limit.mockResolvedValueOnce([]);
    await expect(hasPermission("ghost", "users.view")).resolves.toBe(false);
  });

  it("permissions 为 null 时保守返回 false", async () => {
    chain.limit.mockResolvedValueOnce([{ name: "editor", permissions: null }]);
    await expect(hasPermission("editor", "users.view")).resolves.toBe(false);
  });
});

describe("listGrantedPermissions（P2-10 菜单权限注入）", () => {
  it("admin 返回全量权限点（含 internal:*）且不查库（admin 短路无回归）", async () => {
    const granted = await listGrantedPermissions("admin");
    expect(granted).toEqual([...CONTRACT_PERMISSION_POINTS]);
    // 回归防线：NavExtension 可声明 internal:* 权限点，admin 必须全部命中
    expect(granted).toContain("internal:app-accounts:view");
    expect(selectMock).not.toHaveBeenCalled();
  });

  it("normal-user 仅返回 dashboard.view（角色启用时）", async () => {
    chain.limit.mockResolvedValueOnce([{ name: "normal-user", enabled: true, permissions: [] }]);
    await expect(listGrantedPermissions("normal-user")).resolves.toEqual(["dashboard.view"]);
  });

  it("内置角色被禁用 → 空集合（角色禁用即时失效）", async () => {
    chain.limit.mockResolvedValueOnce([{ name: "normal-user", enabled: false, permissions: [] }]);
    await expect(listGrantedPermissions("normal-user")).resolves.toEqual([]);
  });

  it("自定义角色返回 roles.permissions", async () => {
    chain.limit.mockResolvedValueOnce([{ name: "editor", enabled: true, permissions: ["users.view", "audit.view"] }]);
    await expect(listGrantedPermissions("editor")).resolves.toEqual(["users.view", "audit.view"]);
  });

  it("自定义角色查无结果 / permissions 为 null → 空集合", async () => {
    chain.limit.mockResolvedValueOnce([]);
    await expect(listGrantedPermissions("ghost")).resolves.toEqual([]);
    chain.limit.mockResolvedValueOnce([{ name: "editor", enabled: true, permissions: null }]);
    await expect(listGrantedPermissions("editor")).resolves.toEqual([]);
  });
});
