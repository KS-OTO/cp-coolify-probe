import { sql, type SQL } from "drizzle-orm";

/**
 * `src/data/policies-admin-filters.ts` 单测：ILIKE 转义与四类筛选条件。
 */
import { describe, expect, it } from "bun:test";

import { PgDialect } from "drizzle-orm/pg-core";

import { likePattern, pushEntryFilters, type AdminEntryFilters } from "./policies-admin-filters";

const dialect = new PgDialect();

/** 把条件数组渲染成 SQL 文本与参数（与真实查询同样的 drizzle 路径） */
function render(where: SQL[]): { text: string; params: unknown[] } {
  const query = dialect.sqlToQuery(sql`SELECT 1 WHERE ${sql.join(where, sql` AND `)}`);
  return { text: query.sql, params: query.params };
}
describe("likePattern", () => {
  it("未传或空串返回 null（不生成条件）", () => {
    expect(likePattern(undefined)).toBeNull();
    expect(likePattern("")).toBeNull();
    expect(likePattern("   ")).toBeNull();
  });

  it("转义 % / _ / \\ 并包上前后通配符", () => {
    expect(likePattern("100%_off\\path")).toBe("%100\\%\\_off\\\\path%");
    expect(likePattern("  Ads.Example.COM  ")).toBe("%Ads.Example.COM%");
  });
});

describe("pushEntryFilters", () => {
  it("四类条件全部追加且参数绑定顺序稳定", () => {
    const where: SQL[] = [];
    pushEntryFilters(where, { q: "ads", entryType: "regex", origin: "source", enabled: false });

    const query = render(where);
    expect(query.text).toContain("(en.pattern ILIKE $1 OR en.raw_pattern ILIKE $2)");
    expect(query.text).toContain("en.entry_type = $3");
    expect(query.text).toContain("en.origin = $4");
    expect(query.text).toContain("en.enabled = $5");
    expect(query.params).toEqual(["%ads%", "%ads%", "regex", "source", false]);
  });

  it("只传部分筛选时只生成对应条件", () => {
    const where: SQL[] = [];
    pushEntryFilters(where, { enabled: true } satisfies AdminEntryFilters);

    const query = render(where);
    expect(query.text).not.toContain("ILIKE");
    expect(query.text).not.toContain("en.entry_type");
    expect(query.text).toContain("en.enabled = $1");
    expect(query.params).toEqual([true]);
  });
});
