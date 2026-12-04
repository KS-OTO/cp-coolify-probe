/**
 * `check-orpc-codes` 门禁的单测：引号形态与常量引用都必须在扫描面内。
 *
 * 背景（Wave 3 裁定 P0-4d）：原正则只认双引号，App 面 76 处 `ORPCError`
 * 改个引号即隐身；常量引用则完全不在统计内。
 */
import { describe, expect, it } from "bun:test";

import { isAppSurface, judge, scanSource } from "./check-orpc-codes";

const APP_FILE = "src/extensions/internal/devices/procedures.ts";
const CP_FILE = "src/server/procedures/users.ts";

describe("scanSource", () => {
  it("双引号字面量被识别", () => {
    expect(scanSource('throw new ORPCError("RATE_LIMITED", { message: "x" });')).toEqual([
      { line: 1, kind: "literal", name: "RATE_LIMITED" },
    ]);
  });

  it("单引号与模板串字面量同样被识别", () => {
    const source = ["throw new ORPCError('FORBIDDEN');", "throw new ORPCError(`TIMEOUT`);"].join("\n");
    expect(scanSource(source)).toEqual([
      { line: 1, kind: "literal", name: "FORBIDDEN" },
      { line: 2, kind: "literal", name: "TIMEOUT" },
    ]);
  });

  it("常量引用记为 reference 而非字面量", () => {
    expect(scanSource('throw new ORPCError(STATS_ERROR_CODES.rateLimited, { message: "x" });')).toEqual([
      { line: 1, kind: "reference", name: "STATS_ERROR_CODES.rateLimited" },
    ]);
  });

  it("首参换行时仍识别并归位到字面量所在行", () => {
    const source = ["const x = 1;", "throw new ORPCError(", '  "CONFLICT",'].join("\n");
    expect(scanSource(source)).toEqual([{ line: 3, kind: "literal", name: "CONFLICT" }]);
  });
});

describe("judge", () => {
  it("App 面字面量违规（即使名字在冻结集合内）", () => {
    expect(judge({ line: 7, kind: "literal", name: "RATE_LIMITED" }, APP_FILE)).toContain(
      "App API 面禁止 ORPCError 字面量",
    );
  });

  it("App 面常量引用放行", () => {
    expect(judge({ line: 7, kind: "reference", name: "STATS_ERROR_CODES.replay" }, APP_FILE)).toBeNull();
  });

  it("CP 面冻结名字放行、新名字违规", () => {
    expect(judge({ line: 3, kind: "literal", name: "UNAUTHORIZED" }, CP_FILE)).toBeNull();
    expect(judge({ line: 3, kind: "literal", name: "BRAND_NEW" }, CP_FILE)).toContain("未登记的错误名");
  });

  it("rule-data 豁免文件放行", () => {
    expect(
      judge({ line: 40, kind: "literal", name: "RATE_LIMITED" }, "src/extensions/internal/rule-data/procedures.ts"),
    ).toBeNull();
  });
});

describe("isAppSurface", () => {
  it("内部域非 admin 文件属于 App 面，admin 前缀与外部目录不属于", () => {
    expect(isAppSurface(APP_FILE)).toBe(true);
    expect(isAppSurface("src/extensions/internal/app-accounts/admin-router.ts")).toBe(false);
    expect(isAppSurface(CP_FILE)).toBe(false);
  });
});
