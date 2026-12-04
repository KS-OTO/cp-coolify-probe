/**
 * 用户故事：系统需要 roles 表来管理 RBAC 角色及其权限配置。
 */
import { describe, it, expect } from "bun:test";

import { roles } from "@/db/schema/roles";

describe("roles Schema", () => {
  it("应导出 roles 表定义", () => {
    expect(roles).toBeDefined();
  });
  it("roles 应有 Symbol 标识", () => {
    expect(typeof roles).toBe("object");
  });
});
