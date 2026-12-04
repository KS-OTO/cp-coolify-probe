/**
 * 组织树纯函数单测（`organization-tree.ts`）：
 * 建树、编辑排除自身子树、层级缩进展平、顶层占位常量。
 */
import { describe, expect, it } from "bun:test";

import { buildOrgTree, flattenOrgTree, ROOT_OPTION_VALUE, type AdminOrgItem } from "./organization-tree";

/** 构造组织行（只填测试关心的字段）。 */
function org(id: string, parentId: string | null, name = id): AdminOrgItem {
  return {
    id,
    name,
    description: null,
    parentId,
    memberCount: 0,
    createdAt: "2026-11-23T00:00:00.000Z",
  };
}

describe("buildOrgTree", () => {
  it("按 parentId 组装两级树（顶层 parentId=null）", () => {
    const tree = buildOrgTree([org("root", null), org("child", "root"), org("other", null)]);
    expect(tree.map((n) => n.value)).toEqual(["root", "other"]);
    expect(tree[0]?.children.map((n) => n.value)).toEqual(["child"]);
    expect(tree[1]?.children).toEqual([]);
  });

  it("excludeId 同时排除自身与其子树", () => {
    const tree = buildOrgTree([org("root", null), org("child", "root"), org("grand", "child")], "child");
    expect(tree.map((n) => n.value)).toEqual(["root"]);
    expect(tree[0]?.children).toEqual([]);
  });

  it("孤儿节点（父级不在列表）不会挂到顶层", () => {
    expect(buildOrgTree([org("orphan", "missing")])).toEqual([]);
  });
});

describe("flattenOrgTree", () => {
  it("深度优先展平并用全角空格缩进", () => {
    const tree = buildOrgTree([org("root", null, "总部"), org("child", "root", "研发")]);
    expect(flattenOrgTree(tree)).toEqual([
      { value: "root", label: "总部" },
      { value: "child", label: "　研发" },
    ]);
  });

  it("空树返回空数组", () => {
    expect(flattenOrgTree([])).toEqual([]);
  });
});

describe("ROOT_OPTION_VALUE", () => {
  it("顶层占位不是空串（Select 不接受空 value）", () => {
    expect(ROOT_OPTION_VALUE).toBe("__root__");
    expect(ROOT_OPTION_VALUE.length).toBeGreaterThan(0);
  });
});
