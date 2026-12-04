/**
 * `listAssignablePermissionPoints` 的可发放全集测试（对抗审计 B 组 P1-11）。
 *
 * 背景：`internal:*` 等动作只登记在 `API_KEY_SCOPES`，原先不并入本函数，
 * 导致管理员也无法给自己的 Key 授予 `internal:app-accounts:view`——打
 * `/rule-data`、`/app-accounts` 一律 403「API Key 权限不足」。
 *
 * 隔离策略：`@/lib/auth/permissions` 引 DB 链，按文件既有约定 mock；
 * `@/lib/auth/permission-catalog` 是纯常量模块，用真实值断言「全量并入」。
 */
import { describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));
mock.module("@/lib/auth/permissions", () => ({
  ADMIN_ONLY_PERMISSIONS: { "users.view": true, "roles.manage": true },
  USER_GRANTABLE_PERMISSIONS: ["dashboard.view"],
}));

const { API_KEY_SCOPES } = await import("@/lib/auth/permission-catalog");
const { listAssignablePermissionPoints } = await import("./api-key-permissions");

describe("listAssignablePermissionPoints", () => {
  it("并入 admin 专属点、可授予点与本流专用点", async () => {
    const points = await listAssignablePermissionPoints();
    expect(points).toContain("users.view");
    expect(points).toContain("roles.manage");
    expect(points).toContain("dashboard.view");
    expect(points).toContain("uploads.access");
    expect(points).toContain("api-keys.create");
  });

  it("API_KEY_SCOPES 全量可发放（internal:* 与 organization:read 不再缺席）", async () => {
    const points = new Set(await listAssignablePermissionPoints());
    const missing = API_KEY_SCOPES.filter((scope) => !points.has(scope));
    expect(missing).toEqual([]);
    // 抽查：这两个点曾被 B 组实测为「管理员自己的 Key 也 403」
    expect(points.has("internal:app-accounts:view")).toBe(true);
    expect(points.has("internal:rule-data:read")).toBe(true);
  });

  it("结果去重", async () => {
    const points = await listAssignablePermissionPoints();
    expect(new Set(points).size).toBe(points.length);
  });
});
