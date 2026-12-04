/**
 * `app_account_legacy_ids` schema 单测：旧 ID 主键、用户级联与反查索引。
 */
import { describe, it } from "bun:test";

import { appAccountLegacyIds } from "@/db/schema/app-account-legacy-ids";
import { expectTableShape } from "@/db/schema/test-utils";

describe("app_account_legacy_ids", () => {
  it("old_account_id 主键，user_id 级联删除且有反查索引", () => {
    expectTableShape(appAccountLegacyIds, {
      name: "app_account_legacy_ids",
      primary: ["old_account_id"],
      onDelete: "cascade",
      foreignColumn: "id",
      indexes: ["app_account_legacy_ids_user_id_idx"],
    });
  });
});
