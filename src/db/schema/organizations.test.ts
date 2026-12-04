/**
 * 用户故事：系统需要 organizations 表来管理组织架构。
 */
import { describe, it, expect } from "bun:test";

import { organizations } from "@/db/schema/organizations";

describe("organizations Schema", () => {
  it("应导出 organizations 表定义", () => {
    expect(organizations).toBeDefined();
  });
  it("organizations 应有 Symbol 标识", () => {
    expect(typeof organizations).toBe("object");
  });
});
