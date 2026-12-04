/**
 * audit 单测（issue #110 §5.3）：recordRuleDataAudit 入参契约 + 静默容错 +
 * bearerFromHeaders 提取。mock @/data/audit-logs 隔离 DB。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

const mockInsertOperationLog = mock(async () => {});
mock.module("@/data/audit-logs", () => ({
  insertOperationLog: (...args: unknown[]) => mockInsertOperationLog(...(args as [unknown])),
}));

// mock.module 必须先于被测模块执行（bun:test 装配顺序）——静态 import 无法满足
const { bearerFromHeaders, recordRuleDataAudit } = await import("./audit");

const BASE_HEADERS = new Headers({
  "x-forwarded-for": "203.0.113.9",
});

beforeEach(() => {
  mockInsertOperationLog.mockClear();
  mockInsertOperationLog.mockImplementation(async () => {});
});

describe("recordRuleDataAudit", () => {
  it("全量入参：operationType/summary/userName/targetId/ip 按契约落日志", async () => {
    await recordRuleDataAudit({
      action: "upload",
      userId: "u-1",
      fileId: "f-1",
      fileName: "rules.jsonl",
      deviceId: "dev-1",
      headers: BASE_HEADERS,
    });

    expect(mockInsertOperationLog).toHaveBeenCalledTimes(1);
    expect(mockInsertOperationLog.mock.calls[0]![0]).toEqual({
      userId: "u-1",
      userName: "u-1",
      operationType: "rule-data.upload",
      targetResource: "rule-file",
      targetId: "f-1",
      summary: "规则文件 upload，name=rules.jsonl，device=dev-1",
      ip: "203.0.113.9",
      requestId: expect.any(String),
    });
  });

  it("缺省 fileName/deviceId → summary 仅动作短语；targetId undefined", async () => {
    await recordRuleDataAudit({
      action: "download",
      userId: "u-1",
      headers: new Headers(),
    });

    const logged = mockInsertOperationLog.mock.calls[0]![0] as Record<string, unknown>;
    expect(logged.summary).toBe("规则文件 download");
    expect(logged.operationType).toBe("rule-data.download");
    expect(logged.targetId).toBeUndefined();
    expect(logged.ip).toBeUndefined();
  });

  it("无 x-forwarded-for → 回退 x-real-ip", async () => {
    await recordRuleDataAudit({
      action: "remove",
      userId: "u-1",
      headers: new Headers({ "x-real-ip": "198.51.100.7" }),
    });

    const logged = mockInsertOperationLog.mock.calls[0]![0] as {
      ip?: string;
      summary?: string;
    };
    expect(logged.ip).toBe("198.51.100.7");
    expect(logged.summary).toBe("规则文件 remove");
  });

  it("insertOperationLog 抛错 → 不向外抛（审计失败不阻断业务）", async () => {
    mockInsertOperationLog.mockImplementation(async () => {
      throw new Error("db down");
    });
    await expect(
      recordRuleDataAudit({
        action: "upload",
        userId: "u-1",
        headers: BASE_HEADERS,
      }),
    ).resolves.toBeUndefined();
  });
});

describe("bearerFromHeaders", () => {
  it("标准 Bearer 头 → 提取 token", () => {
    expect(bearerFromHeaders(new Headers({ authorization: "Bearer tok-1" }))).toBe("tok-1");
  });

  it("非 Bearer / 缺失 / 空 token → null", () => {
    expect(bearerFromHeaders(new Headers({ authorization: "Token tok-1" }))).toBeNull();
    expect(bearerFromHeaders(new Headers())).toBeNull();
    expect(bearerFromHeaders(new Headers({ authorization: "Bearer " }))).toBeNull();
  });
});
