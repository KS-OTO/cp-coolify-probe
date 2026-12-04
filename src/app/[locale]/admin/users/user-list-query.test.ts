/**
 * 用户列表查询参数构造单测。
 */
import { describe, expect, it } from "bun:test";

import { buildUserListQuery, emptyUserListFilters } from "./user-list-query";

describe("buildUserListQuery", () => {
  it("默认仅分页与固定排序", () => {
    expect(buildUserListQuery(emptyUserListFilters())).toEqual({
      page: 1,
      pageSize: 20,
      sortBy: "createdAt",
      sortDirection: "desc",
    });
  });

  it("有效筛选映射为 action 入参（搜索 trim、状态布尔、时间 ISO）", () => {
    expect(
      buildUserListQuery({
        ...emptyUserListFilters(),
        page: 2,
        search: " alice ",
        role: "admin",
        loginMethod: "email",
        status: "banned",
        kind: "app",
        devices: "active",
        policy: "none",
        consent: "revoked",
        createdFrom: "2026-01-01",
        createdTo: "2026-02-01",
        phoneBound: "bound",
        phoneVerified: "verified",
      }),
    ).toMatchObject({
      page: 2,
      keyword: "alice",
      role: "admin",
      loginMethod: "email",
      banned: true,
      kind: "app",
      devices: "active",
      policy: "none",
      consent: "revoked",
      phoneBound: true,
      phoneVerified: true,
    });
  });
});
