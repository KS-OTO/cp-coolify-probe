/**
 * 条目域接线单测（P2-02）：路由键与错误映射随路由导出。
 *
 * 真实验证在 `tests/api/entries.test.ts`（E2E），这里只锁导出面。
 */
import { describe, expect, it } from "bun:test";

import { ENTRY_ERROR_STATUS_MAP, entriesRouter, resetEntryRateLimits } from "./router";

describe("entriesRouter（条目域接线）", () => {
  it("导出四端点：listEntries / createEntry / updateEntry / deleteEntry", () => {
    expect(Object.keys(entriesRouter).toSorted()).toEqual(["createEntry", "deleteEntry", "listEntries", "updateEntry"]);
  });

  it("错误码 → HTTP 状态映射随路由导出", () => {
    expect(ENTRY_ERROR_STATUS_MAP["EC-50"]).toBe(404);
    expect(ENTRY_ERROR_STATUS_MAP["EC-22"]).toBe(409);
    expect(ENTRY_ERROR_STATUS_MAP.RATE_LIMITED).toBe(429);
  });

  it("频控复位可重复调用（测试隔离用）", () => {
    expect(() => {
      resetEntryRateLimits();
      resetEntryRateLimits();
    }).not.toThrow();
  });
});
