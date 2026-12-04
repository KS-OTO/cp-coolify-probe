/**
 * 审计日志徽章配色测试：类型词表后缀命中与未知回退、状态配色。
 */
import { describe, expect, it } from "bun:test";

import { badgeClassFor, operationStatusClass } from "./log-badges";

describe("log-badges", () => {
  it("历史 CRUD 整值命中成功/信息/危险配色", () => {
    expect(badgeClassFor("CREATE")).toContain("text-success");
    expect(badgeClassFor("UPDATE")).toContain("text-info");
    expect(badgeClassFor("DELETE")).toContain("text-destructive");
  });

  it("新词表按 `.` 后缀命中（user.update → update 配色）", () => {
    expect(badgeClassFor("user.update")).toBe(badgeClassFor("UPDATE"));
    expect(badgeClassFor("role.create")).toBe(badgeClassFor("CREATE"));
  });

  it("未知类型回退中性配色", () => {
    expect(badgeClassFor("LEGACY")).toBe("bg-muted text-muted-foreground");
    expect(badgeClassFor("unknown.delete")).toContain("text-destructive");
  });

  it("操作状态配色：成功绿、失败红", () => {
    expect(operationStatusClass("success")).toContain("text-success");
    expect(operationStatusClass("error")).toContain("text-destructive");
  });
});
