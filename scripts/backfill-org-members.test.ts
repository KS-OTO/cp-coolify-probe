import { describe, expect, it } from "bun:test";

import { buildOwnerPlan, parseArgs, selectZeroMemberOrgs } from "./backfill-org-members";

describe("parseArgs（CLI 参数）", () => {
  it("默认 dry-run（无 --apply）", () => {
    expect(parseArgs([])).toEqual({ apply: false });
  });

  it("--apply 置位；--admin-user-id 取紧随值", () => {
    expect(parseArgs(["--apply", "--admin-user-id", "usr_1"])).toEqual({ apply: true, adminUserId: "usr_1" });
  });

  it("--admin-user-id 缺失值/误跟选项 → 抛错（防静默跑错 owner）", () => {
    expect(() => parseArgs(["--admin-user-id"])).toThrow();
    expect(() => parseArgs(["--admin-user-id", "--apply"])).toThrow();
  });
});

describe("selectZeroMemberOrgs（纯筛选）", () => {
  it("剔除已有成员的组织，保持顺序", () => {
    expect(selectZeroMemberOrgs(["a", "b", "c"], new Set(["b"]))).toEqual(["a", "c"]);
  });

  it("全部有成员 → 空", () => {
    expect(selectZeroMemberOrgs(["a"], new Set(["a"]))).toEqual([]);
  });
});

describe("buildOwnerPlan（owner 解析结果 → 插入计划）", () => {
  it("owner 缺失：全部候选进 missingAdmin，零 insert（不写部分状态）", () => {
    const plan = buildOwnerPlan(["a", "b"], undefined);
    expect(plan.missingAdmin).toEqual(["a", "b"]);
    expect(plan.inserts).toHaveLength(0);
  });

  it("owner 存在：逐组织生成 role=owner 行，id 非空且唯一", () => {
    const plan = buildOwnerPlan(["a", "b", "c"], "usr_admin");
    expect(plan.missingAdmin).toEqual([]);
    expect(plan.inserts.map((row) => row.organizationId)).toEqual(["a", "b", "c"]);
    for (const row of plan.inserts) {
      expect(row.role).toBe("owner");
      expect(row.userId).toBe("usr_admin");
      expect(row.id.length).toBeGreaterThan(0);
    }
    expect(new Set(plan.inserts.map((row) => row.id)).size).toBe(3);
  });
});
