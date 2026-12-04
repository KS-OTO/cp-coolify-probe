/**
 * quota 常量断言（issue #110 D-1 决策锁定）。
 */
import { describe, expect, it } from "bun:test";

import {
  RULE_DATA_DOWNLOAD_TTL_SECONDS,
  RULE_DATA_MAX_BYTES,
  RULE_DATA_MAX_DEPTH,
  RULE_DATA_MAX_FILES,
  RULE_DATA_MAX_LINES,
  RULE_DATA_MAX_LINE_BYTES,
  RULE_DATA_WRITE_RATE_LIMIT,
  RULE_DATA_WRITE_WINDOW_MS,
} from "./quota";

describe("ruleDataQuota（D-1）", () => {
  it("文件数上限 10", () => {
    expect(RULE_DATA_MAX_FILES).toBe(10);
  });

  it("单文件 5MB", () => {
    expect(RULE_DATA_MAX_BYTES).toBe(5 * 1024 * 1024);
  });

  it("行数上限 10000", () => {
    expect(RULE_DATA_MAX_LINES).toBe(10_000);
  });

  it("单行 64KB / 嵌套深度 64（防解析 DoS）", () => {
    expect(RULE_DATA_MAX_LINE_BYTES).toBe(64 * 1024);
    expect(RULE_DATA_MAX_DEPTH).toBe(64);
  });

  it("写限流 6 次/分钟；下载 TTL 300s", () => {
    expect(RULE_DATA_WRITE_RATE_LIMIT).toBe(6);
    expect(RULE_DATA_WRITE_WINDOW_MS).toBe(60_000);
    expect(RULE_DATA_DOWNLOAD_TTL_SECONDS).toBe(300);
  });
});
