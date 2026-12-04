/** 权限点目录：契约权限值的单一来源。 */
import { describe, expect, it } from "bun:test";

import {
  API_KEY_SCOPES,
  AUTHENTICATED_PERMISSION,
  CONTRACT_PERMISSION_POINTS,
  RBAC_PERMISSION_POINTS,
  isContractPermission,
} from "./permission-catalog";

describe("permission-catalog", () => {
  it("RBAC 权限点唯一且包含 dashboard.view", () => {
    expect(new Set(RBAC_PERMISSION_POINTS).size).toBe(RBAC_PERMISSION_POINTS.length);
    expect(RBAC_PERMISSION_POINTS).toContain("dashboard.view");
  });

  it("契约权限点由 RBAC、API Key scope 与登录级标记组成", () => {
    expect(CONTRACT_PERMISSION_POINTS).toHaveLength(RBAC_PERMISSION_POINTS.length + API_KEY_SCOPES.length + 1);
    expect(CONTRACT_PERMISSION_POINTS).toContain(AUTHENTICATED_PERMISSION);
  });

  it("只接受目录内的字符串", () => {
    expect(isContractPermission("users.view")).toBe(true);
    expect(isContractPermission("organization:read")).toBe(true);
    expect(isContractPermission("not-a-permission")).toBe(false);
    expect(isContractPermission(null)).toBe(false);
  });
});
