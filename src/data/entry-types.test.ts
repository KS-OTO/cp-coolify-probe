/**
 * 条目域公共类型单测（P2-02）：常量与领域错误形状。
 *
 * 这些类型被 DAL 与守卫共用（拆出 `entry-types.ts` 是为打断 import 环）。
 */
import { describe, expect, it } from "bun:test";

import { EntryDomainError, TOMBSTONE_TTL_MS } from "./entry-types";

describe("entry-types", () => {
  it("墓碑保留期固定 90 天（APP §1.5 步骤 9）", () => {
    expect(TOMBSTONE_TTL_MS).toBe(90 * 24 * 60 * 60 * 1000);
  });

  it("领域错误携带 code 与 conflicts，可被 instanceof 识别", () => {
    const error = new EntryDomainError("CONFLICT", "黑白互斥冲突", [
      { entryId: "rle_1", kind: "whitelist", pattern: "a.com" },
    ]);
    expect(error).toBeInstanceOf(EntryDomainError);
    expect(error).toBeInstanceOf(Error);
    expect(error.code).toBe("CONFLICT");
    expect(error.message).toBe("黑白互斥冲突");
    expect(error.conflicts).toHaveLength(1);
  });

  it("未传 conflicts 时为空数组（调用方可无脑遍历）", () => {
    const error = new EntryDomainError("NOT_FOUND", "条目不存在");
    expect(error.conflicts).toEqual([]);
  });
});
