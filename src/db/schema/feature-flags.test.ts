/**
 * `feature_flags` schema 形状测试。
 *
 * 用户故事（P1-01 / C-21）：`bootstrap` 与心跳下发的开关必须有真源表，
 * 否则就是「文档里有、库里没有」的假接口。
 */
import { describe, expect, it } from "bun:test";

import { getTableConfig } from "drizzle-orm/pg-core";

import { featureFlags } from "./feature-flags";

describe("featureFlags", () => {
  it("以 key 为主键", () => {
    const config = getTableConfig(featureFlags);
    expect(config.name).toBe("feature_flags");
    expect(config.columns.find((column) => column.name === "key")?.primary).toBe(true);
  });

  it("值可为任意 JSON，并带缺省语义与修改者", () => {
    const names = getTableConfig(featureFlags).columns.map((column) => column.name);
    expect(names).toContain("value");
    expect(names).toContain("fallback");
    expect(names).toContain("updated_by");
  });
});
