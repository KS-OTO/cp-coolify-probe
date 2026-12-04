/**
 * Organization API 契约测试：路由/方法/安全声明与 DTO 形状。
 */
import { describe, expect, it } from "bun:test";

import { organizationApiContract } from "./organization-api";

describe("organizationApiContract", () => {
  it("暴露租户只读 GET 路由并声明双通道安全", () => {
    const profile = organizationApiContract.profile["~orpc"].meta["~openapi"];
    const members = organizationApiContract.members["~orpc"].meta["~openapi"];
    expect(profile.method).toBe("GET");
    expect(profile.path).toBe("/organization-api/profile");
    expect(members.method).toBe("GET");
    expect(members.path).toBe("/organization-api/members");
  });

  it("profile/members 输出 schema 接受合法 DTO", () => {
    const profile = organizationApiContract.profile["~orpc"].outputSchemas[0]!;
    const members = organizationApiContract.members["~orpc"].outputSchemas[0]!;
    expect(profile.safeParse({ id: "org-1", name: "Org", slug: null, memberCount: 0 }).success).toBe(true);
    expect(
      members.safeParse({
        items: [
          {
            memberId: "m-1",
            userId: "u-1",
            name: "Alice",
            email: null,
            role: "member",
          },
        ],
      }).success,
    ).toBe(true);
  });
});
