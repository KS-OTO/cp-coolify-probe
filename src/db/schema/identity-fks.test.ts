/**
 * 身份外键不变量：所有业务 account_id 外键必须指向 users(id)。
 *
 * 这是 D4 的回归防护；`app_accounts` 已删除，任何重新指向它的迁移都会被本测试拦住。
 */
import { describe, expect, it } from "bun:test";

import { getTableConfig } from "drizzle-orm/pg-core";

import { appFeedback } from "@/db/schema/app-feedback";
import { appNotifications } from "@/db/schema/app-notifications";
import { deviceAccountLinks, devices } from "@/db/schema/devices";
import { diagnosticBundles } from "@/db/schema/diagnostic-bundles";
import { ruleSets } from "@/db/schema/policies";
import { statsPurgeJobs } from "@/db/schema/stats-purge";

const businessTables = [
  devices,
  deviceAccountLinks,
  ruleSets,
  statsPurgeJobs,
  diagnosticBundles,
  appNotifications,
  appFeedback,
] as const;

describe("身份外键不变量", () => {
  for (const table of businessTables) {
    it(`${getTableConfig(table).name}.account_id → users.id`, () => {
      const config = getTableConfig(table);
      const fk = config.foreignKeys.find((key) =>
        key.reference().columns.some((column) => column.name === "account_id"),
      );
      expect(fk).toBeDefined();
      const reference = fk!.reference();
      expect(getTableConfig(reference.foreignTable).name).toBe("users");
      expect(reference.foreignColumns.map((column) => column.name)).toEqual(["id"]);
    });
  }
});
