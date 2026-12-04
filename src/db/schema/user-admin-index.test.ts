/**
 * `user_admin_index` schema 单测：聚合列、主键、外键级联与筛选索引。
 */
import { describe, expect, it } from "bun:test";

import { getTableConfig } from "drizzle-orm/pg-core";

import { userAdminIndex } from "@/db/schema/user-admin-index";

describe("user_admin_index", () => {
  it("聚合列固定且不含 last_auth_at", () => {
    const config = getTableConfig(userAdminIndex);
    const columns = config.columns.map((column) => column.name);
    expect(columns).toContain("has_app");
    expect(columns).toContain("active_devices");
    expect(columns).toContain("policy_status");
    expect(columns).toContain("consent_unset");
    expect(columns).not.toContain("last_auth_at");
  });

  it("user_id 主键且级联删除", () => {
    const config = getTableConfig(userAdminIndex);
    expect(config.columns.filter((column) => column.primary).map((column) => column.name)).toEqual(["user_id"]);
    expect(config.foreignKeys[0]?.onDelete).toBe("cascade");
  });

  it("筛选索引齐备", () => {
    const names = getTableConfig(userAdminIndex).indexes.map((index) => index.config.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "user_admin_index_has_app_idx",
        "user_admin_index_policy_status_idx",
        "user_admin_index_active_devices_idx",
      ]),
    );
  });
});
