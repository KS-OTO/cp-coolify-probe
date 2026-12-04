import { describe, expect, it } from "bun:test";

import { getTableConfig } from "drizzle-orm/pg-core";

import { twoFactor } from "./two-factor";

/**
 * two_factor 表 schema 导出契约（better-auth twoFactor 插件要求，契约 §5.10）。
 *
 * 列定义与迁移一致性由 drizzle 迁移快照校验；此处断言表定义可加载且关键列齐全。
 */
describe("two-factor schema 导出", () => {
  it("导出表定义与行类型", async () => {
    const mod = await import("./two-factor");
    expect(mod.twoFactor).toBeDefined();
  });

  it("包含 better-auth 1.7 twoFactorTableFields 要求的列", () => {
    const columns = Object.keys(twoFactor);
    expect(columns).toContain("id");
    expect(columns).toContain("secret");
    expect(columns).toContain("backupCodes");
    expect(columns).toContain("userId");
    expect(columns).toContain("verified");
    expect(columns).toContain("failedVerificationCount");
    expect(columns).toContain("lockedUntil");
  });
});

/** DDL 配置：getTableConfig 实例化列外键回调与额外配置回调（索引）。 */
const twoFactorConfig = getTableConfig(twoFactor);

describe("two_factor 表 DDL 形状（索引 / 外键）", () => {
  it("userId 与 secret 各建索引（按用户取密钥、按密钥反查行）", () => {
    expect(twoFactorConfig.indexes).toHaveLength(2);
    const indexedColumns = twoFactorConfig.indexes.map((entry) =>
      entry.config.columns.map((column) => ("name" in column ? column.name : undefined)),
    );
    expect(indexedColumns).toEqual([["user_id"], ["secret"]]);
  });

  it("userId 外键指向 users.id 且随用户删除级联清理", () => {
    const fk = twoFactorConfig.foreignKeys[0];
    expect(fk.reference().columns.map((column) => column.name)).toEqual(["user_id"]);
    expect(fk.reference().foreignTable[Symbol.for("drizzle:Name")]).toBe("users");
    expect(fk.reference().foreignColumns.map((column) => column.name)).toEqual(["id"]);
    expect(fk.onDelete).toBe("cascade");
  });
});
