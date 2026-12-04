import { describe, expect, it } from "bun:test";

import type { BetterAuthDBSchema } from "@better-auth/core/db";
import { getAuthTables } from "@better-auth/core/db";
import { boolean, index, pgTable, text, timestamp } from "drizzle-orm/pg-core";

import { cliAdapterSchema, cliAuthOptions } from "@/lib/auth/cli";

import { diffAuthSchema } from "./auth-schema-check";

const usersFixture = pgTable("fixture_users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  optionalWithDefault: text("optional_col"),
  tightColumn: boolean("tight_col").notNull(),
  jsonColumn: text("json_col"),
});

const baseField = { type: "string" as const, required: true };

describe("diffAuthSchema（官方期望 vs drizzle 实际）", () => {
  it("表未注册 → missing-table error", () => {
    const expected = {
      fixtureModel: { modelName: "fixture", fields: { id: baseField } },
    } as unknown as BetterAuthDBSchema;
    const findings = diffAuthSchema(expected, {});
    expect(findings).toHaveLength(1);
    expect(findings[0]?.kind).toBe("missing-table");
    expect(findings[0]?.severity).toBe("error");
  });

  it("required 列的 DB 字段名解析不到表属性键 → missing-column error（A-16 蛇形 fieldName 类）", () => {
    const expected = {
      usersFixture: {
        modelName: "usersFixture",
        fields: { parentId: { ...baseField, fieldName: "parent_id" } },
      },
    } as unknown as BetterAuthDBSchema;
    const findings = diffAuthSchema(expected, { usersFixture });
    expect(findings.some((f) => f.kind === "missing-column" && f.detail.includes("parent_id"))).toBe(true);
  });

  it("官方可选 + 实际 NOT NULL 无官方默认值 → notnull-no-default warn", () => {
    const expected = {
      usersFixture: {
        modelName: "usersFixture",
        fields: {
          id: baseField,
          name: { ...baseField, required: false },
        },
      },
    } as unknown as BetterAuthDBSchema;
    const findings = diffAuthSchema(expected, { usersFixture });
    // name 实际 notNull、官方可选且无 defaultValue → warn；tight_col 不在 expected 中（走 extra info）
    const warns = findings.filter((f) => f.kind === "notnull-no-default");
    expect(warns).toHaveLength(1);
    expect(warns[0]?.detail).toContain("name");
  });

  it("required 列可空 → notnull-mismatch error", () => {
    const expected = {
      usersFixture: {
        modelName: "usersFixture",
        fields: { id: baseField, optionalWithDefault: { ...baseField, required: true } },
      },
    } as unknown as BetterAuthDBSchema;
    const findings = diffAuthSchema(expected, { usersFixture });
    expect(findings.some((f) => f.kind === "notnull-mismatch" && f.detail.includes("optional_col"))).toBe(true);
  });

  it("官方 string vs 实际非文本类型 → type-mismatch（A-56 jsonb 类）", () => {
    const wide = pgTable("fixture_wide", { id: text("id").primaryKey(), at: timestamp("at", { withTimezone: true }) });
    const expected = {
      wide: { modelName: "wide", fields: { id: baseField, at: { ...baseField, type: "string" } } },
    } as unknown as BetterAuthDBSchema;
    const findings = diffAuthSchema(expected, { wide });
    expect(findings.some((f) => f.kind === "type-mismatch" && f.detail.includes("timestamp"))).toBe(true);
  });

  it("字段级 index:true 缺失 → missing-index error；同列 unique 索引可覆盖非唯一期望", () => {
    const plain = pgTable("fixture_plain", { id: text("id").primaryKey(), identifier: text("identifier").notNull() });
    const expected = {
      plain: { modelName: "plain", fields: { id: baseField, identifier: { ...baseField, index: true } } },
    } as unknown as BetterAuthDBSchema;
    expect(diffAuthSchema(expected, { plain }).some((f) => f.kind === "missing-index")).toBe(true);

    const indexed = pgTable(
      "fixture_plain",
      { id: text("id").primaryKey(), identifier: text("identifier").notNull() },
      (table) => [index("fixture_plain_identifier_idx").on(table.identifier)],
    );
    expect(diffAuthSchema(expected, { plain: indexed }).some((f) => f.kind === "missing-index")).toBe(false);

    const uniqueCol = pgTable("fixture_plain", {
      id: text("id").primaryKey(),
      identifier: text("identifier").notNull().unique(),
    });
    expect(diffAuthSchema(expected, { plain: uniqueCol }).some((f) => f.kind === "missing-index")).toBe(false);
  });

  it("主键 id 不报 extra-column（官方 fields 不含 id，与 schema-diff 同口径）", () => {
    const expected = {
      usersFixture: { modelName: "usersFixture", fields: { id: baseField } },
    } as unknown as BetterAuthDBSchema;
    const extras = diffAuthSchema(expected, { usersFixture }).filter((f) => f.kind === "extra-column");
    expect(extras.some((f) => f.detail.includes('"id"'))).toBe(false);
  });

  it("KNOWN_DEVIATIONS 命中 → error 降级 info 并标注 waived", () => {
    const userFixture = pgTable("fixture_user", { id: text("id").primaryKey(), email: text("email") });
    const expected = {
      user: {
        modelName: "user",
        fields: { id: baseField, email: baseField },
      },
    } as unknown as BetterAuthDBSchema;
    const findings = diffAuthSchema(expected, { user: userFixture });
    const emailFinding = findings.find((f) => f.kind === "notnull-mismatch");
    expect(emailFinding?.severity).toBe("info");
    expect(emailFinding?.detail).toContain("[waived]");
    expect(emailFinding?.detail).toContain('"email"');
  });

  it("仓库扩展列 → extra-column info（不计 error）", () => {
    const expected = {
      usersFixture: { modelName: "usersFixture", fields: { id: baseField } },
    } as unknown as BetterAuthDBSchema;
    const findings = diffAuthSchema(expected, { usersFixture });
    const extras = findings.filter((f) => f.kind === "extra-column");
    expect(extras.every((f) => f.severity === "info")).toBe(true);
    expect(extras.some((f) => f.detail.includes("json_col"))).toBe(true);
  });

  it("冒烟：真实 cli.ts options 的全部官方模型均已注册（missing-table=0；W1 fieldName 落地前 parent_id missing-column 属预期）", () => {
    const findings = diffAuthSchema(getAuthTables(cliAuthOptions as never), cliAdapterSchema);
    expect(findings.filter((f) => f.kind === "missing-table")).toHaveLength(0);
  });
});
