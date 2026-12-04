import { describe, expect, it } from "bun:test";

import { defaultStatements } from "better-auth/plugins/organization/access";

import { ORGANIZATION_PERMISSION_REGISTRY } from "./organization-permissions";

/**
 * UI 权限矩阵必须逐项对齐官方 statements——新增/改名资源或动作会让
 * `create-role` 端点抛 `INVALID_RESOURCE`，UI 出现「可勾选但保存失败」。
 */
describe("ORGANIZATION_PERMISSION_REGISTRY（UI 动态角色权限矩阵）", () => {
  it("资源集合与官方 defaultStatements 完全一致（无多余、无缺失）", () => {
    expect(Object.keys(ORGANIZATION_PERMISSION_REGISTRY).toSorted()).toEqual(
      [...Object.keys(defaultStatements), "apiKey"].toSorted(),
    );
  });

  it("每个资源的动作集合与官方 statements 完全一致", () => {
    for (const [resource, actions] of Object.entries(defaultStatements)) {
      expect(Object.keys(ORGANIZATION_PERMISSION_REGISTRY[resource]!.actions)).toEqual([...actions]);
    }
    expect(Object.keys(ORGANIZATION_PERMISSION_REGISTRY.apiKey!.actions)).toEqual([
      "create",
      "read",
      "update",
      "delete",
    ]);
  });

  it("资源与动作标签均为非空文案（三语本地化由后续批次覆盖）", () => {
    for (const definition of Object.values(ORGANIZATION_PERMISSION_REGISTRY)) {
      expect(definition.label?.length).toBeGreaterThan(0);
      for (const label of Object.values(definition.actions)) {
        expect(label.length).toBeGreaterThan(0);
      }
    }
  });
});
