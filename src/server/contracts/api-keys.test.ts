import { getOpenAPIMeta } from "@orpc/openapi";

import { describe, it, expect } from "bun:test";

import {
  adminApiKeySchema,
  apiKeyCreateInputSchema,
  apiKeyListInputSchema,
  apiKeySchema,
  apiKeysContract,
} from "./api-keys";

const isoDate = "2026-01-01T00:00:00.000Z";

const validKey = {
  id: "k1",
  name: "生产环境",
  prefix: "otb_live_ab12",
  status: "active",
  createdVia: "manual",
  lastUsedAt: null,
  expiresAt: null,
  createdAt: isoDate,
  revokedAt: null,
};

describe("apiKeysContract 结构", () => {
  it("包含 list/create/revoke/adminList 四个路由", () => {
    for (const key of ["list", "create", "revoke", "adminList"]) {
      expect(apiKeysContract[key as keyof typeof apiKeysContract], `缺少 ${key}`).toBeDefined();
    }
  });

  it("revoke 路由为 POST /api-keys/{id}/revoke", () => {
    expect(getOpenAPIMeta(apiKeysContract.revoke)?.method).toBe("POST");
    expect(getOpenAPIMeta(apiKeysContract.revoke)?.path).toBe("/api-keys/{id}/revoke");
  });
});

describe("apiKeyListInputSchema（列表排序入参）", () => {
  it("缺省归一为 createdAt desc（兼容既有列表语义）", () => {
    expect(apiKeyListInputSchema.parse({})).toEqual({
      sortBy: "createdAt",
      sortDirection: "desc",
    });
    expect(apiKeyListInputSchema.parse(undefined)).toEqual({
      sortBy: "createdAt",
      sortDirection: "desc",
    });
  });

  it("接受白名单字段与方向", () => {
    expect(apiKeyListInputSchema.parse({ sortBy: "name", sortDirection: "asc" })).toEqual({
      sortBy: "name",
      sortDirection: "asc",
    });
  });

  it("白名单外字段拒绝（防任意列排序）", () => {
    expect(apiKeyListInputSchema.safeParse({ sortBy: "keyHash" }).success).toBe(false);
    expect(apiKeyListInputSchema.safeParse({ sortDirection: "sideways" }).success).toBe(false);
  });
});

describe("apiKeySchema（Key DTO）", () => {
  it("安全红线：DTO 不含 keyHash 与明文 key 字段", () => {
    const keys = Object.keys(apiKeySchema.shape);
    expect(keys).not.toContain("keyHash");
    expect(keys).not.toContain("plaintext");
    expect(keys).not.toContain("key");
  });

  it("接受合法 DTO（含过期时间）", () => {
    const parsed = apiKeySchema.parse({ ...validKey, expiresAt: isoDate, revokedAt: isoDate });
    expect(parsed.status).toBe("active");
  });

  it("status 枚举外拒绝", () => {
    expect(apiKeySchema.safeParse({ ...validKey, status: "expired" }).success).toBe(false);
  });
});

describe("adminApiKeySchema（Admin 全平台 DTO）", () => {
  const owner = { id: "u1", name: "张三", email: "zhangsan@example.com" };
  const adminKey = {
    ...validKey,
    configId: "organization",
    referenceId: "org-1",
    createdBy: "u1",
    organizationId: "org-1",
    organizationName: "华东研发中心",
    owner,
  };

  it("扩展归属类型、引用、创建人、组织与归属人", () => {
    expect(adminApiKeySchema.parse(adminKey)).toMatchObject({
      configId: "organization",
      referenceId: "org-1",
      createdBy: "u1",
      organizationId: "org-1",
      organizationName: "华东研发中心",
      owner,
    });
  });

  it("允许 createdBy / 组织 / 归属人为 null（组织 Key 缺签发人）", () => {
    const parsed = adminApiKeySchema.parse({
      ...adminKey,
      configId: "default",
      referenceId: "u1",
      createdBy: null,
      organizationId: null,
      organizationName: null,
      owner: null,
    });
    expect(parsed.owner).toBeNull();
  });

  it("缺少 referenceId 拒绝", () => {
    const { referenceId, ...rest } = adminKey;
    expect(referenceId).toBe("org-1");
    expect(adminApiKeySchema.safeParse(rest).success).toBe(false);
  });

  it("configId 枚举外拒绝", () => {
    expect(adminApiKeySchema.safeParse({ ...adminKey, configId: "tenant" }).success).toBe(false);
  });
});

describe("apiKeyCreateInputSchema（创建入参）", () => {
  it("接受 name + 可选 expiresAt（ISO 日期）", () => {
    expect(apiKeyCreateInputSchema.parse({ name: "测试", expiresAt: "2027-01-01" }).expiresAt).toBe("2027-01-01");
  });

  it("不传 expiresAt = 永不过期", () => {
    expect(apiKeyCreateInputSchema.parse({ name: "测试" }).expiresAt).toBeUndefined();
  });

  it("空 name 拒绝", () => {
    expect(apiKeyCreateInputSchema.safeParse({ name: "" }).success).toBe(false);
  });

  it("name 超长（>50）拒绝", () => {
    expect(apiKeyCreateInputSchema.safeParse({ name: "x".repeat(51) }).success).toBe(false);
  });

  it("expiresAt 非日期拒绝", () => {
    expect(apiKeyCreateInputSchema.safeParse({ name: "测试", expiresAt: "明天" }).success).toBe(false);
  });
});
