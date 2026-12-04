/**
 * 对象存储配置表 schema 测试（issue #179）。
 *
 * 断言：表名/物理列集合、主键、唯一索引、白名单 CHECK、FK restrict 与
 * 可空列语义——列变更必须与迁移成对演进。
 */
import { describe, expect, it } from "bun:test";

import { getTableConfig } from "drizzle-orm/pg-core";

import {
  storageAddressingValues,
  storageBackends,
  storageProviderValues,
  storageRoutableScopeValues,
  storageScopeRoutes,
  storageTestStatusValues,
} from "./storage-backends";

/** 列名集合（snake_case，与迁移 SQL 一致） */
function columnNames(table: Parameters<typeof getTableConfig>[0]): string[] {
  return getTableConfig(table)
    .columns.map((column) => column.name)
    .toSorted();
}

/** 索引名集合 */
function indexNames(table: Parameters<typeof getTableConfig>[0]): string[] {
  return getTableConfig(table).indexes.map((index) => index.config.name);
}

/** CHECK 名集合 */
function checkNames(table: Parameters<typeof getTableConfig>[0]): string[] {
  return getTableConfig(table).checks.map((check) => check.name);
}

describe("storage_backends 表 schema", () => {
  const config = getTableConfig(storageBackends);

  it("表名与物理列集合固定", () => {
    expect(config.name).toBe("storage_backends");
    expect(columnNames(storageBackends)).toEqual(
      [
        "id",
        "name",
        "provider",
        "endpoint",
        "region",
        "bucket",
        "access_key_id",
        "secret_encrypted",
        "public_base_url",
        "addressing",
        "enabled",
        "last_test_status",
        "last_test_message",
        "last_tested_at",
        "created_at",
        "updated_at",
      ].toSorted(),
    );
  });

  it("text 主键与必填列", () => {
    expect(storageBackends.id.primary).toBe(true);
    for (const column of [
      storageBackends.name,
      storageBackends.provider,
      storageBackends.endpoint,
      storageBackends.region,
      storageBackends.bucket,
      storageBackends.accessKeyId,
      storageBackends.secretEncrypted,
      storageBackends.addressing,
      storageBackends.enabled,
    ]) {
      expect(column.notNull).toBe(true);
    }
  });

  it("可空列：公开基址与测试结果", () => {
    for (const column of [
      storageBackends.publicBaseUrl,
      storageBackends.lastTestStatus,
      storageBackends.lastTestMessage,
      storageBackends.lastTestedAt,
    ]) {
      expect(column.notNull).toBe(false);
    }
    expect(storageBackends.enabled.default).toBe(true);
    expect(storageBackends.addressing.default).toBe("auto");
  });

  it("唯一索引：展示名与 endpoint+bucket 物理目标", () => {
    const names = indexNames(storageBackends);
    expect(names).toContain("storage_backends_name_uq");
    expect(names).toContain("storage_backends_target_uq");
    const target = config.indexes.find((index) => index.config.name === "storage_backends_target_uq");
    expect(target?.config.unique).toBe(true);
    expect(target?.config.columns.map((column) => column.name)).toEqual(["endpoint", "bucket"]);
  });

  it("白名单 CHECK 与 TS 常量同源", () => {
    const names = checkNames(storageBackends);
    expect(names).toContain("storage_backends_provider_allowed");
    expect(names).toContain("storage_backends_addressing_allowed");
    expect(names).toContain("storage_backends_test_status_allowed");
    expect([...storageProviderValues]).toEqual(["tencent-cos", "aliyun-oss", "s3-compatible"]);
    expect([...storageAddressingValues]).toEqual(["auto", "virtual-hosted", "path"]);
    expect([...storageTestStatusValues]).toEqual(["success", "failure"]);
  });

  it("长度 CHECK 齐备（防脏数据入库）", () => {
    expect(checkNames(storageBackends)).toEqual(
      expect.arrayContaining([
        "storage_backends_name_length",
        "storage_backends_endpoint_length",
        "storage_backends_region_length",
        "storage_backends_bucket_length",
        "storage_backends_access_key_id_length",
        "storage_backends_secret_ciphertext_length",
        "storage_backends_public_base_url_length",
        "storage_backends_test_message_length",
      ]),
    );
  });
});

describe("storage_scope_routes 表 schema", () => {
  const config = getTableConfig(storageScopeRoutes);

  it("scope 为 text 主键（非复合主键）", () => {
    expect(config.name).toBe("storage_scope_routes");
    expect(config.primaryKeys).toHaveLength(0);
    expect(storageScopeRoutes.scope.primary).toBe(true);
    expect(columnNames(storageScopeRoutes)).toEqual(["backend_id", "scope", "updated_at"]);
  });

  it("可路由 scope 白名单与已接入消费一致", () => {
    expect([...storageRoutableScopeValues]).toEqual(["site-logo", "avatar", "document", "diagnostics"]);
    expect(checkNames(storageScopeRoutes)).toContain("storage_scope_routes_scope_allowed");
  });

  it("backend_id 外键 on delete restrict（被路由引用时禁止删除）", () => {
    expect(config.foreignKeys).toHaveLength(1);
    const [foreignKey] = config.foreignKeys;
    expect(foreignKey?.onDelete).toBe("restrict");
    expect(foreignKey?.reference().columns.map((column) => column.name)).toEqual(["backend_id"]);
    expect(storageScopeRoutes.backendId.notNull).toBe(true);
  });

  it("backend_id 建索引（按后端查绑定）", () => {
    expect(indexNames(storageScopeRoutes)).toContain("storage_scope_routes_backend_idx");
  });
});
