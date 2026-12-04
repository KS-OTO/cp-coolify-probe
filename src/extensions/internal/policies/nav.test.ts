/**
 * 防护配置导航扩展单测：挂到「用户与组织」组、隐藏且带权限点。
 */
import { describe, expect, it } from "bun:test";

import { policiesNavExtension } from "./nav";

describe("policiesNavExtension", () => {
  it("挂到用户与组织组，隐藏路由且仅 admin 可见", () => {
    expect(policiesNavExtension.parentPath).toBe("/admin/users-organizations");
    expect(policiesNavExtension.items).toHaveLength(1);
    expect(policiesNavExtension.items[0]).toMatchObject({
      path: "/admin/policies/:policyId",
      name: "nav.admin.policyDetail",
      hideInMenu: true,
      requiresAdmin: true,
    });
  });
});
