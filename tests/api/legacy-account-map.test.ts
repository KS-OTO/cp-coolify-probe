/**
 * 旧 ULID → users.id 兜底映射（真实 DB，事务回滚）。
 */
import { describe, expect, it } from "bun:test";

import { generateId } from "@better-auth/core/utils/id";

import { getAdminAppAccount } from "@/data/app-account-detail";
import { db } from "@/db";
import { appAccountLegacyIds } from "@/db/schema/app-account-legacy-ids";
import { users } from "@/db/schema/users";

describe("app_account_legacy_ids", () => {
  it("旧 ULID 详情链接解析到统一用户", async () => {
    const rollback = new Error("rollback");
    await expect(
      db.transaction(async (tx) => {
        const userId = generateId();
        const oldAccountId = `old_${userId.slice(0, 20)}`;
        await tx.insert(users).values({ id: userId, name: "Legacy" });
        await tx.insert(appAccountLegacyIds).values({ oldAccountId, userId });

        const detail = await getAdminAppAccount(oldAccountId, tx);
        expect(detail?.account.accountId).toBe(userId);
        throw rollback;
      }),
    ).rejects.toThrow("rollback");
  });
});
