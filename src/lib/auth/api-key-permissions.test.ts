/**
 * api-key 权限子集纯函数测试（Phase 7：null 不可绕过 / 通配 * / Statements 形状）。
 *
 * `listAssignablePermissionPoints` 依赖 `@/lib/auth/permissions`（静态引 DB 链），
 * 由 `api-key-server-plugin.test.ts` 在隔离 mock 下覆盖；本文件只测纯函数，
 * 避免跨文件 mock 影响他人测试。
 */
import { describe, expect, it } from "bun:test";

import {
  API_KEY_PERMISSION_RESOURCE,
  API_KEY_WILDCARD_PERMISSION,
  keyAllowsPermission,
  toApiKeyStatements,
} from "./api-key-permissions";

describe("keyAllowsPermission（fail-closed）", () => {
  it("未声明子集（null/undefined/{}）一律拒绝", () => {
    expect(keyAllowsPermission(null, "users.delete")).toBe(false);
    expect(keyAllowsPermission(undefined, "users.delete")).toBe(false);
    expect(keyAllowsPermission({}, "users.delete")).toBe(false);
  });

  it("同资源同名权限点放行，其余拒绝", () => {
    const permissions = toApiKeyStatements(["users.view", "api-keys.revoke"]);
    expect(keyAllowsPermission(permissions, "users.view")).toBe(true);
    expect(keyAllowsPermission(permissions, "users.delete")).toBe(false);
    expect(keyAllowsPermission({ other: ["users.view"] }, "users.view")).toBe(false);
    expect(keyAllowsPermission({ cp: [] }, "users.view")).toBe(false);
  });

  it("显式通配 * 全量放行；仅限 cp 资源", () => {
    expect(keyAllowsPermission(toApiKeyStatements([API_KEY_WILDCARD_PERMISSION]), "users.delete")).toBe(true);
    expect(keyAllowsPermission({ other: [API_KEY_WILDCARD_PERMISSION] }, "users.delete")).toBe(false);
  });
});

describe("toApiKeyStatements", () => {
  it("形状固定为 { cp: points } 且复制入参", () => {
    const points = ["users.view"];
    const statements = toApiKeyStatements(points);
    expect(statements).toEqual({ [API_KEY_PERMISSION_RESOURCE]: ["users.view"] });
    expect(statements.cp).not.toBe(points);
  });
});
