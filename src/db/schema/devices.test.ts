import { readdirSync, readFileSync } from "node:fs";

/**
 * `devices` 域 schema 形状测试。
 *
 * 用户故事（P1-01 / C-40）：设备会话表**不得**出现明文字段，设备台账必须能
 * 表达「匿名登记 → claim」「suspend 仍占位」「自救码一次性」三种状态。
 */
import { describe, expect, it } from "bun:test";

import { getTableConfig } from "drizzle-orm/pg-core";

import { deviceAccountLinks, deviceSessions, devices } from "./devices";

/** 列名集合（snake_case，与迁移 SQL 一致） */
function columnNames(table: Parameters<typeof getTableConfig>[0]): string[] {
  return getTableConfig(table)
    .columns.map((column) => column.name)
    .toSorted();
}

/**
 * 取出 SQL 片段中的字符串常量块（drizzle `StringChunk.value`）。
 *
 * @param chunk - `where.queryChunks` 的元素（列引用或字面量块）
 * @returns 拼接后的字面量文本；非字面量块返回 `null`
 */
function stringChunkText(chunk: unknown): string | null {
  if (typeof chunk !== "object" || chunk === null || !("value" in chunk)) return null;
  const { value } = chunk;
  if (!Array.isArray(value)) return null;
  return value.filter((part): part is string => typeof part === "string").join("");
}

/**
 * 取出 SQL 片段中列引用的列名（drizzle `ExtraConfigColumn.name`）。
 *
 * @param chunk - `where.queryChunks` 的元素
 * @returns 列名（snake_case）；非列引用返回 `null`
 */
function chunkColumnName(chunk: unknown): string | null {
  if (typeof chunk !== "object" || chunk === null || !("name" in chunk)) return null;
  return typeof chunk.name === "string" ? chunk.name : null;
}

describe("devices", () => {
  it("具备归属、状态、占位与自救码列", () => {
    const names = columnNames(devices);
    for (const name of [
      "device_id",
      "account_id",
      "status",
      "role",
      "public_key_spki",
      "resume_code_hash",
      "slot_held",
      "last_heartbeat_at",
      "last_seen_at",
    ]) {
      expect(names).toContain(name);
    }
  });

  it("account_id 为空表示匿名登记阶段（claim 后才写入）", () => {
    const column = getTableConfig(devices).columns.find((c) => c.name === "account_id");
    expect(column?.notNull).toBe(false);
  });
});

describe("deviceSessions", () => {
  it("只存 token_hash，无明文令牌列", () => {
    const names = columnNames(deviceSessions);
    expect(names).toContain("token_hash");
    expect(names).not.toContain("token");
    expect(names).not.toContain("device_token");
  });

  it("token_hash 为主键，且记录滑动过期与吊销原因", () => {
    const config = getTableConfig(deviceSessions);
    expect(config.columns.find((c) => c.name === "token_hash")?.primary).toBe(true);
    const names = config.columns.map((column) => column.name);
    expect(names).toContain("sliding_expires_at");
    expect(names).toContain("revoked_at");
    expect(names).toContain("revoked_reason");
  });
});

describe("deviceAccountLinks", () => {
  it("记录加入方式与结束时间（保留历史）", () => {
    const names = columnNames(deviceAccountLinks);
    for (const name of ["link_id", "device_id", "account_id", "status", "joined_via", "ended_at"]) {
      expect(names).toContain(name);
    }
  });

  it("一设备仅一条未结束关联（device_id 部分唯一索引）", () => {
    const index = getTableConfig(deviceAccountLinks).indexes.find(
      (item) => item.config.name === "device_account_links_active_device_uq",
    );
    expect(index, "缺 device_account_links_active_device_uq：active 关联可被重复插入").toBeDefined();
    expect(index?.config.unique).toBe(true);
    expect(index?.config.columns.map((column) => column.name)).toEqual(["device_id"]);
    // 谓词只压 `ended_at IS NULL`：历史行不参与唯一性，关联史得以保留。
    const chunks = index?.config.where?.queryChunks ?? [];
    expect(chunks.map(chunkColumnName).filter((name) => name !== null)).toEqual(["ended_at"]);
    expect(chunks.map(stringChunkText).join("")).toBe(" is null");
  });

  it("迁移 0044 先收敛存量重复再建部分唯一索引", () => {
    const dir = new URL("../../../drizzle/", import.meta.url);
    const file = readdirSync(dir)
      .filter((name) => name.startsWith("0044_") && name.endsWith(".sql"))
      .toSorted()[0];
    expect(file, "缺 drizzle/0044_*.sql：运行 bun run db:generate 后补收敛语句").toBeTruthy();
    const migration = readFileSync(new URL(`../../../drizzle/${file}`, import.meta.url), "utf8");
    expect(migration).toContain(
      'CREATE UNIQUE INDEX "device_account_links_active_device_uq" ON "device_account_links" USING btree ("device_id") WHERE "device_account_links"."ended_at" is null',
    );
    // 顺序敏感：脏行必须在建索引前清掉，否则迁移直接失败。
    expect(migration).toMatch(/UPDATE "device_account_links"[\s\S]*CREATE UNIQUE INDEX/);
  });
});
