import { describe, expect, it } from "bun:test";

import { cleanupExpiredDeviceCodes, parseArgs, summarizeCleanup } from "./cleanup-device-codes";

describe("parseArgs（CLI 参数）", () => {
  it("默认执行删除（cron 语义）", () => {
    expect(parseArgs([])).toEqual({ dryRun: false });
  });

  it("--dry-run 只统计", () => {
    expect(parseArgs(["--dry-run"])).toEqual({ dryRun: true });
  });

  it("忽略未知参数", () => {
    expect(parseArgs(["--verbose"])).toEqual({ dryRun: false });
  });
});

describe("summarizeCleanup（输出文案）", () => {
  it("dry-run：输出待删除行数", () => {
    expect(summarizeCleanup({ expired: 5, deleted: 0 })).toContain("待删除 5 行");
    expect(summarizeCleanup({ expired: 5, deleted: 0 })).toContain("dry-run");
  });

  it("写入：输出删除行数与过期总数", () => {
    expect(summarizeCleanup({ expired: 5, deleted: 4 })).toBe("[cleanup-device-codes] 已删除 4 行（过期总数 5）");
  });

  it("零过期行时按 dry-run 文案输出 0", () => {
    expect(summarizeCleanup({ expired: 0, deleted: 0 })).toContain("待删除 0 行");
  });
});

describe("cleanupExpiredDeviceCodes（连接前置校验）", () => {
  it("缺少连接串时显式抛错，不静默跳过", () => {
    expect(cleanupExpiredDeviceCodes({ url: "" })).rejects.toThrow("DATABASE_URL 未设置");
  });
});
