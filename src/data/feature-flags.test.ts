/**
 * feature_flags 读模型单测（P1-05）：只下发布尔开关，点分键转端侧驼峰。
 *
 * `server-only` 与 `@/db` 全部替身；断言只覆盖对外契约（键名形态与过滤），
 * 不测 drizzle 链式调用的实现细节。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

let rows: Array<{ key: string; value: unknown }> = [];

const select = mock(() => ({ from: () => Promise.resolve(rows) }));
mock.module("@/db", () => ({ db: { select } }));

// mock.module 必须先于被测模块执行
const { readBooleanFeatureFlags, toAppFlagKey } = await import("./feature-flags");

beforeEach(() => {
  select.mockClear();
  rows = [];
});

describe("toAppFlagKey", () => {
  it("点分键转端侧驼峰（APP 02 §3.6 示例键）", () => {
    expect(toAppFlagKey("stats.uplinkEnabled")).toBe("statsUplinkEnabled");
    expect(toAppFlagKey("stats.aggregateEnabled")).toBe("statsAggregateEnabled");
    expect(toAppFlagKey("feature.policySync")).toBe("featurePolicySync");
  });

  it("已是驼峰/无点的键原样保留", () => {
    expect(toAppFlagKey("statsAggregateEnabled")).toBe("statsAggregateEnabled");
    expect(toAppFlagKey("killswitch")).toBe("killswitch");
  });
});

describe("readBooleanFeatureFlags", () => {
  it("只收布尔值，非布尔（字符串/数字/null/对象）一律不下发", async () => {
    rows = [
      { key: "stats.uplinkEnabled", value: true },
      { key: "stats.aggregateEnabled", value: false },
      { key: "stats.reportMode", value: "aggregate" },
      { key: "limits.devices", value: 10 },
      { key: "ui.theme", value: null },
      { key: "ai.enabled", value: { rollout: 0.5 } },
    ];

    expect(await readBooleanFeatureFlags()).toEqual({
      statsUplinkEnabled: true,
      statsAggregateEnabled: false,
    });
    expect(select).toHaveBeenCalledTimes(1);
  });

  it("空表 → 空对象（不臆造默认开关）", async () => {
    expect(await readBooleanFeatureFlags()).toEqual({});
  });
});
