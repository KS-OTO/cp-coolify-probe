import { getOpenAPIMeta } from "@orpc/openapi";

import { describe, it, expect } from "bun:test";

import {
  organizationCreateInputSchema,
  organizationDetailSchema,
  organizationMemberSchema,
  organizationTreeNodeSchema,
  organizationsContract,
  organizationUpdateInputSchema,
} from "./organizations";

const isoDate = "2026-01-01T00:00:00.000Z";

const validDetail = {
  id: "org1",
  name: "总部",
  slug: "hq",
  description: null,
  parentId: null,
  memberCount: 3,
  createdAt: isoDate,
  updatedAt: isoDate,
};

describe("organizationsContract 结构", () => {
  it("包含全部契约路由", () => {
    for (const key of ["tree", "get", "create", "update", "delete", "members"]) {
      expect(organizationsContract[key as keyof typeof organizationsContract], `缺少 ${key}`).toBeDefined();
    }
  });

  it("tree 路由为 GET /organizations/tree", () => {
    expect(getOpenAPIMeta(organizationsContract.tree)?.method).toBe("GET");
    expect(getOpenAPIMeta(organizationsContract.tree)?.path).toBe("/organizations/tree");
  });
});

describe("organizationDetailSchema（组织详情 DTO）", () => {
  it("接受合法详情", () => {
    expect(organizationDetailSchema.parse(validDetail).memberCount).toBe(3);
  });

  it("memberCount 为负拒绝", () => {
    expect(organizationDetailSchema.safeParse({ ...validDetail, memberCount: -1 }).success).toBe(false);
  });
});

describe("organizationTreeNodeSchema（递归树节点）", () => {
  it("接受嵌套 children 结构", () => {
    const tree = {
      id: "org1",
      name: "总部",
      description: null,
      parentId: null,
      memberCount: 1,
      createdAt: isoDate,
      children: [
        {
          id: "org2",
          name: "子部门",
          description: null,
          parentId: "org1",
          memberCount: 0,
          createdAt: isoDate,
          children: [],
        },
      ],
    };
    const parsed = organizationTreeNodeSchema.parse(tree);
    expect(parsed.children).toHaveLength(1);
    expect(parsed.children[0].name).toBe("子部门");
  });

  it("缺少 children 拒绝", () => {
    expect(
      organizationTreeNodeSchema.safeParse({
        id: "org1",
        name: "x",
        description: null,
        parentId: null,
        memberCount: 0,
        createdAt: isoDate,
      }).success,
    ).toBe(false);
  });
});

describe("organizationMemberSchema（组织成员）", () => {
  it("接受合法成员", () => {
    expect(
      organizationMemberSchema.safeParse({
        id: "u1",
        memberId: "m1",
        name: "Alice",
        email: null,
        role: "user",
      }).success,
    ).toBe(true);
  });
});

describe("organizationCreateInputSchema（新建组织）", () => {
  it("接受 name + 可选 description/parentId", () => {
    const parsed = organizationCreateInputSchema.parse({ name: "研发部" });
    expect(parsed.name).toBe("研发部");
    expect(organizationCreateInputSchema.safeParse({ name: "a", parentId: "org1" }).success).toBe(true);
  });

  it("空 name 拒绝", () => {
    expect(organizationCreateInputSchema.safeParse({ name: "" }).success).toBe(false);
  });

  it("name 超长（>100）拒绝", () => {
    expect(organizationCreateInputSchema.safeParse({ name: "x".repeat(101) }).success).toBe(false);
  });

  it("description 超长（>200）拒绝", () => {
    expect(organizationCreateInputSchema.safeParse({ name: "a", description: "x".repeat(201) }).success).toBe(false);
  });
});

describe("organizationUpdateInputSchema（编辑组织）", () => {
  it("接受部分可选字段", () => {
    expect(organizationUpdateInputSchema.safeParse({ id: "org1", name: "新名" }).success).toBe(true);
    expect(organizationUpdateInputSchema.safeParse({ id: "org1" }).success).toBe(true);
  });

  it("空 id 拒绝", () => {
    expect(organizationUpdateInputSchema.safeParse({ id: "" }).success).toBe(false);
  });
});
