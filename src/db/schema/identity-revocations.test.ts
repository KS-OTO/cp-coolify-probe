/**
 * `identity_revocations` schema 单测：主键、外键级联与索引。
 */
import { describe, it } from "bun:test";

import { identityRevocations } from "@/db/schema/identity-revocations";
import { expectTableShape } from "@/db/schema/test-utils";

describe("identity_revocations", () => {
  it("user_id 主键且级联删除，revoked_at 有索引", () => {
    expectTableShape(identityRevocations, {
      name: "identity_revocations",
      primary: ["user_id"],
      onDelete: "cascade",
      foreignColumn: "id",
      indexes: ["identity_revocations_revoked_at_idx"],
    });
  });
});
