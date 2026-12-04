import { describe, expect, it } from "bun:test";

import { apikey } from "./api-key";

describe("apikey 表（better-auth api-key 插件，#135/#136）", () => {
  it("关键列齐备（id/configId/referenceId/key/enable/expiry/审计列）", () => {
    const columns = Object.keys(apikey);
    for (const col of [
      "id",
      "configId",
      "name",
      "start",
      "referenceId",
      "prefix",
      "key",
      "enabled",
      "expiresAt",
      "createdAt",
      "updatedAt",
      "permissions",
      "metadata",
    ]) {
      expect(columns, `缺列 ${col}`).toContain(col);
    }
  });

  it("enabled 默认 true（非空布尔）", () => {
    expect(apikey.enabled.notNull).toBe(true);
    expect(apikey.enabled.hasDefault).toBe(true);
  });

  it("key 列非空（哈希查询键）", () => {
    expect(apikey.key.notNull).toBe(true);
  });
});
