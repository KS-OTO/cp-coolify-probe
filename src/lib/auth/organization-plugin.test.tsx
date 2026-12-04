/**
 * `organizationPlugin` UI 插件工厂测试（A-32：与服务端组织插件参数对齐）。
 *
 * - 默认值与服务端同源：`allowOrganizationCreation:false`（`plg` 侧
 *   `allowUserToCreateOrganization:false`）、`slugPrefix:"@"`（catch-all 路由
 *   的 `@` 段校验同一常量）
 * - 调用方显式传值优先（prov 传同名值行为不变）
 * - 官方 core 插件的能力（id / viewPaths / settingsTabs）与自定义视图
 *   （auth 侧 acceptInvitation、settings 侧 organizations）均保留
 */
import { describe, it, expect } from "bun:test";

import { ORGANIZATION_SLUG_PREFIX, organizationPlugin } from "./organization-plugin";

/** 取插件工厂返回值（options 经 coreOrganizationPlugin 归一前，直接读结构） */
function build(options?: Parameters<typeof organizationPlugin>[0]) {
  return organizationPlugin(options ?? {});
}

describe("organizationPlugin（UI 组织插件工厂）", () => {
  it("导出 @ 前缀常量，与路由段校验同源（A-83）", () => {
    expect(ORGANIZATION_SLUG_PREFIX).toBe("@");
  });

  it("默认关闭组织创建并对齐 slug 前缀（服务端 allowUserToCreateOrganization:false）", () => {
    const plugin = build();
    expect(plugin.id).toBe("organization");
    expect(plugin.allowOrganizationCreation).toBe(false);
    expect(plugin.slugPrefix).toBe(ORGANIZATION_SLUG_PREFIX);
  });

  it("调用方显式传值覆盖默认（prov 的 slug / hideSlug 等保持原样透传）", () => {
    const plugin = build({ slug: "acme", hideSlug: true, allowOrganizationCreation: true });
    expect(plugin.slug).toBe("acme");
    expect(plugin.hideSlug).toBe(true);
    expect(plugin.allowOrganizationCreation).toBe(true);
    // 未传的默认项仍然生效
    expect(plugin.slugPrefix).toBe(ORGANIZATION_SLUG_PREFIX);
  });

  it("注册官方视图路径与自定义视图/设置页 Tab", () => {
    const plugin = build();
    expect(Object.values(plugin.viewPaths.organization)).toEqual(expect.arrayContaining(["settings", "people"]));
    expect(plugin.views?.auth?.acceptInvitation).toBeDefined();
    expect(plugin.settingsTabs?.map((tab) => tab.view)).toContain("organizations");
  });

  it("localization 透传（三语插件文案来源不变，core 默认值仍合并）", () => {
    const plugin = build({
      localization: { organization: "组织", manage: "管理" } as never,
    });
    expect(plugin.localization?.organization).toBe("组织");
    expect(plugin.localization?.manage).toBe("管理");
  });
});
