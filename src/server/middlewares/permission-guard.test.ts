/** 权限守卫导出面（实现行为由 index.test.ts 全覆盖） */
import { describe, expect, it } from "bun:test";

import { requirePermission } from "./permission-guard";

describe("permission-guard", () => {
  it("导出权限中间件工厂", () => {
    expect(typeof requirePermission).toBe("function");
  });
});
