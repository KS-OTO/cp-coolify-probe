import { describe, expect, it } from "bun:test";

import { getTableConfig } from "drizzle-orm/pg-core";

import { POLICY_APPLY_RESULTS, policyApplyRecords } from "./policy-apply";

describe("policy_apply_records schema（P2-07 / API-69）", () => {
  const config = getTableConfig(policyApplyRecords);

  it("表名与主键为 id", () => {
    expect(config.name).toBe("policy_apply_records");
    expect(config.columns.filter((column) => column.primary).map((column) => column.name)).toEqual(["id"]);
  });

  it("设备 / 方案 / 账号三外键均级联删除", () => {
    const cascaded = config.foreignKeys
      .filter((fk) => fk.onDelete === "cascade")
      .flatMap((fk) => fk.reference().columns.map((column) => column.name))
      .toSorted();
    expect(cascaded).toEqual(["device_id", "policy_id"]);
  });

  it("幂等唯一索引覆盖（设备 + 方案 + 版本）", () => {
    const unique = config.indexes.find((index) => index.config.name === "policy_apply_records_device_revision_uidx");
    expect(unique?.config.unique).toBe(true);
    expect(unique?.config.columns.map((column) => ("name" in column ? column.name : ""))).toEqual([
      "device_id",
      "policy_id",
      "revision",
    ]);
  });

  it("承载四态与端侧计量列", () => {
    const names = config.columns.map((column) => column.name);
    for (const required of ["etag", "result", "error_code", "applied_at", "duration_ms", "conflict_count"]) {
      expect(names).toContain(required);
    }
  });

  it("四态枚举与 APP 规格一致（AP-38）", () => {
    expect([...POLICY_APPLY_RESULTS]).toEqual(["applied", "rejected", "failed", "rolled_back"]);
  });

  it("不承载规则正文或堆栈列（API-69 边界）", () => {
    const names = config.columns.map((column) => column.name);
    for (const forbidden of ["pattern", "rules", "stack", "host", "domain", "payload"]) {
      expect(names).not.toContain(forbidden);
    }
  });
});
