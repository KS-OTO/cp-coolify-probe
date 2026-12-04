/** 通用写审计去重范围。 */
import { describe, expect, it } from "bun:test";

import { hasDedicatedAudit } from "./audit-scope";

function procedureWithPath(path: string) {
  return { "~orpc": { meta: { "~openapi": { path } } } };
}

describe("hasDedicatedAudit", () => {
  it("命中 profile 路由键与 organizations 子树", () => {
    expect(hasDedicatedAudit(["profile", "update"], undefined)).toBe(true);
    expect(hasDedicatedAudit(["profile", "changePassword"], undefined)).toBe(true);
    expect(hasDedicatedAudit(["organizations", "members", "add"], undefined)).toBe(true);
  });

  it("路由键折叠时用 OpenAPI 路径兜底", () => {
    expect(hasDedicatedAudit(["profile"], procedureWithPath("/profile"))).toBe(true);
    expect(hasDedicatedAudit(["profile"], procedureWithPath("/profile/change-password"))).toBe(true);
  });

  it("非专用路径不跳过", () => {
    expect(hasDedicatedAudit(["users", "delete"], procedureWithPath("/users/{id}"))).toBe(false);
    expect(hasDedicatedAudit([], undefined)).toBe(false);
  });
});
