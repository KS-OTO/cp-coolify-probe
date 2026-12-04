/**
 * 策略应用回执 DAL 单测（P2-07）：首报插入、同版本覆盖 `replayed=true`。
 *
 * 假 `DbClient` 按 `kind:table` 回放结果，断言真实调用顺序与写入值。
 */
import { describe, expect, it, mock } from "bun:test";

import type { DbClient } from "@/data/client";

import { createFakeDb, type FakeDbOp as Op } from "./test-utils";

mock.module("@/data/client", () => ({
  resolveClient: (client?: DbClient): DbClient => {
    if (client === undefined) throw new Error("测试必须显式传入 DbClient");
    return client;
  },
}));

const NOW = new Date("2026-11-21T01:00:00.000Z");
const APPLIED_AT = new Date("2026-11-21T00:59:30.000Z");

/** 上报入参 */
function input(overrides: Record<string, unknown> = {}) {
  return {
    deviceId: "dev_01",
    policyId: "pp_01",
    accountId: "acc_01",
    revision: 7,
    etag: 'W/"abc"',
    result: "applied" as const,
    errorCode: null,
    appliedAt: APPLIED_AT,
    durationMs: 1200,
    conflictCount: 0,
    now: NOW,
    ...overrides,
  };
}

const { upsertApplyReport } = await import("@/data/policy-apply");

describe("upsertApplyReport（P2-07）", () => {
  it("首报：插入一行，replayed=false，主键带 par_ 前缀", async () => {
    const log: Op[] = [];
    const client = createFakeDb({ "select:policy_apply_records": () => [] }, log);

    const result = await upsertApplyReport({ ...input(), client });

    expect(result.replayed).toBe(false);
    expect(result.id.startsWith("par_")).toBe(true);

    const insert = log.find((op) => op.kind === "insert");
    expect(insert?.values).toMatchObject({
      deviceId: "dev_01",
      policyId: "pp_01",
      revision: 7,
      etag: 'W/"abc"',
      result: "applied",
      errorCode: null,
      durationMs: 1200,
      conflictCount: 0,
    });
  });

  it("同设备同版本二次上报：覆盖既有行，replayed=true 且不插入", async () => {
    const log: Op[] = [];
    const client = createFakeDb({ "select:policy_apply_records": () => [{ id: "par_existing" }] }, log);

    const result = await upsertApplyReport({
      ...input({ result: "failed", errorCode: "EC-84" }),
      client,
    });

    expect(result).toEqual({ replayed: true, id: "par_existing" });
    const update = log.find((op) => op.kind === "update");
    expect(update?.set).toMatchObject({ result: "failed", errorCode: "EC-84", updatedAt: NOW });
    expect(log.some((op) => op.kind === "insert")).toBe(false);
  });

  it("写入值不改任何 revision 列（只记结果）", async () => {
    const log: Op[] = [];
    const client = createFakeDb({ "select:policy_apply_records": () => [] }, log);

    await upsertApplyReport({ ...input(), client });

    const insert = log.find((op) => op.kind === "insert");
    for (const forbidden of ["policyRevision", "entriesRevision", "networkPolicyRevision"]) {
      expect(insert?.values).not.toHaveProperty(forbidden);
    }
  });
});
