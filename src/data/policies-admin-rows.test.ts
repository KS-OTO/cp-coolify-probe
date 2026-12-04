/**
 * 策略集读模型行归一的单元测试。
 *
 * 覆盖驱动差异：简单协议回 PG 文本、扩展协议回 `Date`、`json_agg` 回字符串。
 */
import { describe, expect, it } from "bun:test";

import {
  normalizeDevices,
  normalizeEntryRow,
  normalizeNetworkPolicy,
  normalizeReceipt,
  type RawApplyReceipt,
  type RawNetworkPolicy,
} from "./policies-admin-rows";

/** 造一个条目行（时间戳用驱动原始形态）。 */
function entryRow(overrides: Record<string, unknown> = {}) {
  return {
    entryId: "rle_01",
    kind: "blacklist",
    entryType: "domain",
    pattern: "ads.example",
    rawPattern: "ADS.example",
    origin: "user",
    sourceId: null,
    note: null,
    category: null,
    enabled: true,
    deletedAt: null,
    updatedAt: "2026-11-21 10:00:00.000000+08",
    ...overrides,
  };
}

describe("normalizeEntryRow", () => {
  it("PG 文本时间戳归一为 ISO 串", () => {
    const row = normalizeEntryRow(entryRow() as never);
    expect(row.updatedAt).toBe("2026-11-21T02:00:00.000Z");
    expect(row.deletedAt).toBeNull();
  });

  it("Date 与墓碑时间同样归一", () => {
    const row = normalizeEntryRow(
      entryRow({ updatedAt: new Date("2026-11-21T02:00:00Z"), deletedAt: "2026-11-20 00:00:00+08" }) as never,
    );
    expect(row.updatedAt).toBe("2026-11-21T02:00:00.000Z");
    expect(row.deletedAt).toBe("2026-11-19T16:00:00.000Z");
  });

  it("不可解析的时间戳降级为空串而不抛错", () => {
    const row = normalizeEntryRow(entryRow({ updatedAt: "not-a-date" }) as never);
    expect(row.updatedAt).toBe("");
  });
});

describe("normalizeDevices", () => {
  it("解析 json_agg 字符串并归一 lastSeenAt", () => {
    const devices = normalizeDevices(
      JSON.stringify([
        {
          deviceId: "dev_01",
          name: "Pixel 9",
          role: "master",
          status: "active",
          lastSeenAt: "2026-11-21 09:00:00.000000+08",
        },
      ]),
    );

    expect(devices).toHaveLength(1);
    expect(devices[0]?.lastSeenAt).toBe("2026-11-21T01:00:00.000Z");
  });

  it("数组直传与 null 时间戳可用", () => {
    const devices = normalizeDevices([
      { deviceId: "dev_02", name: "Mac", role: "member", status: "active", lastSeenAt: null },
    ]);

    expect(devices[0]?.lastSeenAt).toBeNull();
  });

  it("非数组输入返回空数组", () => {
    expect(normalizeDevices(null)).toEqual([]);
    expect(normalizeDevices({})).toEqual([]);
  });
});

describe("normalizeNetworkPolicy", () => {
  it("updatedAt 归一为 ISO 串", () => {
    const row = normalizeNetworkPolicy({
      policyId: "pol_01",
      updatedAt: "2026-11-21 10:00:00.000000+08",
    } as unknown as RawNetworkPolicy);

    expect(row.updatedAt).toBe("2026-11-21T02:00:00.000Z");
  });
});

describe("normalizeReceipt", () => {
  it("appliedAt 归一为 ISO 串", () => {
    const row = normalizeReceipt({
      deviceId: "dev_01",
      appliedAt: new Date("2026-11-21T02:00:00Z"),
    } as unknown as RawApplyReceipt);

    expect(row.appliedAt).toBe("2026-11-21T02:00:00.000Z");
  });
});
