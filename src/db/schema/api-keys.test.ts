/**
 * API Key 表结构契约（src/db/schema/api-keys.ts）
 *
 * 用户故事：管理员为外部客户端签发 API Key，DB 只保存 SHA-256 哈希与前缀，
 * 列表按 userId 过滤、吊销记录时间。因此 schema 必须保证 keyHash 唯一、
 * 不存明文、归属用户级联删除，并具备列表/吊销所需的状态与时间列。
 *
 * 断言方式：用 drizzle `getTableConfig` 读取表配置——这会实例化列的外键回调
 * （`.references(() => …)`）与额外配置回调（索引），因此断言的是真实 DDL 形状，
 * 而不是「导出存在」。
 */
import { describe, it, expect } from "bun:test";

import { getTableConfig } from "drizzle-orm/pg-core";

import { apiKeys, apiKeyStatusValues } from "./api-keys";
import type { ApiKey, ApiKeyStatus, NewApiKey } from "./api-keys";
import { users } from "./users";

describe("API Key 表结构契约 (src/db/schema/api-keys.ts)", () => {
  const config = getTableConfig(apiKeys);

  it("表名与物理列集合固定", () => {
    expect(config.name).toBe("api_keys");
    expect(config.columns.map((column) => column.name).toSorted()).toEqual(
      [
        "id",
        "user_id",
        "name",
        "prefix",
        "key_hash",
        "last_used_at",
        "expires_at",
        "status",
        "created_via",
        "created_at",
        "revoked_at",
      ].toSorted(),
    );
  });

  it("id 为主键，prefix/name 为非空文本", () => {
    expect(apiKeys.id.primary).toBe(true);
    expect(apiKeys.name.notNull).toBe(true);
    expect(apiKeys.prefix.notNull).toBe(true);
    expect(apiKeys.name.dataType).toBe("string");
    expect(apiKeys.prefix.dataType).toBe("string");
  });

  it("安全红线：仅存 keyHash（非空且唯一），不存在明文 key 列", () => {
    expect(apiKeys.keyHash.notNull).toBe(true);
    expect(apiKeys.keyHash.isUnique).toBe(true);
    expect(Object.keys(apiKeys)).not.toContain("key");
    expect(Object.keys(apiKeys)).not.toContain("plaintext");
  });

  it("归属用户的外键为级联删除，且建有 userId 索引", () => {
    expect(config.foreignKeys).toHaveLength(1);
    const [foreignKey] = config.foreignKeys;
    const reference = foreignKey.reference();
    expect(reference.foreignTable).toBe(users);
    expect(reference.columns.map((column) => column.name)).toEqual(["user_id"]);
    expect(reference.foreignColumns.map((column) => column.name)).toEqual(["id"]);
    expect(foreignKey.onDelete).toBe("cascade");

    const userIdIndex = config.indexes.find((entry) =>
      entry.config.columns.some((column) => "name" in column && column.name === "user_id"),
    );
    expect(userIdIndex).toBeDefined();
    expect(userIdIndex?.config.unique).toBe(false);
  });

  it("状态列默认 active 且可选值固定为 active/revoked", () => {
    expect(apiKeyStatusValues).toEqual(["active", "revoked"]);
    expect(apiKeys.status.notNull).toBe(true);
    expect(apiKeys.status.default).toBe("active");
    expect(apiKeys.status.enumValues).toEqual(["active", "revoked"]);
  });

  it("过期/吊销列可空，创建时间自动填充", () => {
    expect(apiKeys.expiresAt.notNull).toBe(false);
    expect(apiKeys.lastUsedAt.notNull).toBe(false);
    expect(apiKeys.revokedAt.notNull).toBe(false);
    expect(apiKeys.createdAt.notNull).toBe(true);
    expect(apiKeys.createdAt.hasDefault).toBe(true);
  });

  it("类型导出可被引用", () => {
    const row = null as unknown as ApiKey;
    const insert = null as unknown as NewApiKey;
    const status: ApiKeyStatus = "revoked";
    expect(row).toBeNull();
    expect(insert).toBeNull();
    expect(status).toBe("revoked");
  });
});
