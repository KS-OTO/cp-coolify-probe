/**
 * 认证 Schema 单元测试
 *
 * 用户故事：
 * - 作为用户，我希望 API Key 名称长度受限、过期时间为合法 ISO 日期
 * - v2.2：UpdateProfileSchema / ChangePasswordSchema 已随 Server Action 删除
 *   （better-auth-ui 官方组件直连 better-auth API，审计下沉 databaseHooks）
 */
import { describe, it, expect } from "bun:test";

import { CreateApiKeySchema, ApiKeyIdSchema, AdminListApiKeysSchema } from "./auth";

describe("CreateApiKeySchema", () => {
  it("接受合法入参（名称 + 可选过期时间）", () => {
    const result = CreateApiKeySchema.safeParse({
      name: "dev-key",
      expiresAt: "2027-01-01T00:00:00.000Z",
    });
    expect(result.success).toBe(true);
  });

  it("接受无过期时间", () => {
    const result = CreateApiKeySchema.safeParse({ name: "dev-key" });
    expect(result.success).toBe(true);
  });

  it("拒绝空名称", () => {
    const result = CreateApiKeySchema.safeParse({ name: "" });
    expect(result.success).toBe(false);
  });

  it("拒绝超长名称（超过 50 字符）", () => {
    const result = CreateApiKeySchema.safeParse({ name: "k".repeat(51) });
    expect(result.success).toBe(false);
  });

  it("拒绝非法日期", () => {
    const result = CreateApiKeySchema.safeParse({ name: "dev-key", expiresAt: "not-a-date" });
    expect(result.success).toBe(false);
  });
});

describe("ApiKeyIdSchema", () => {
  it("接受非空 ID", () => {
    const result = ApiKeyIdSchema.safeParse({ id: "key_123" });
    expect(result.success).toBe(true);
  });

  it("拒绝空 ID", () => {
    const result = ApiKeyIdSchema.safeParse({ id: "" });
    expect(result.success).toBe(false);
  });
});

describe("AdminListApiKeysSchema", () => {
  it("接受仅分页参数", () => {
    const result = AdminListApiKeysSchema.safeParse({ page: 1, pageSize: 20 });
    expect(result.success).toBe(true);
  });

  it("接受可选搜索词与分页参数", () => {
    const result = AdminListApiKeysSchema.safeParse({ page: 2, pageSize: 10, search: "prod" });
    expect(result.success).toBe(true);
  });
});
