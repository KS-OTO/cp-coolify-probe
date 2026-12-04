/**
 * 用户列表筛选条件单测：每个维度只追加自己的子句，默认仅排除软删用户。
 */
import { describe, expect, it } from "bun:test";

import { buildUserFilters, DELETED_EMAIL_PATTERN, type ListUsersParams } from "./users-filters";

/** 无筛选基线 */
function params(overrides: Partial<ListUsersParams> = {}): ListUsersParams {
  return {
    page: 1,
    pageSize: 20,
    search: undefined,
    role: undefined,
    banned: undefined,
    loginMethod: undefined,
    sortBy: undefined,
    sortDirection: undefined,
    ...overrides,
  };
}

describe("buildUserFilters", () => {
  it("默认只排除软删用户", () => {
    expect(buildUserFilters(params())).toHaveLength(1);
    expect(DELETED_EMAIL_PATTERN).toBe("deleted-%@deleted.local");
  });

  it("身份类型 / 设备 / 防护 / 同意 / 时间各自追加一个子句", () => {
    expect(buildUserFilters(params({ kind: "app" }))).toHaveLength(2);
    expect(buildUserFilters(params({ devices: "active" }))).toHaveLength(2);
    expect(buildUserFilters(params({ policy: "none" }))).toHaveLength(2);
    expect(buildUserFilters(params({ consent: "revoked" }))).toHaveLength(2);
    expect(buildUserFilters(params({ lastAuthFrom: new Date() }))).toHaveLength(2);
    expect(buildUserFilters(params({ createdFrom: new Date() }))).toHaveLength(2);
    expect(buildUserFilters(params({ emailVerified: false }))).toHaveLength(2);
  });

  it("kind=all 不追加类型子句", () => {
    expect(buildUserFilters(params({ kind: "all" }))).toHaveLength(1);
  });
});
