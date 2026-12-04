import { describe, expect, it } from "bun:test";

import { AcceptInvitation } from "@/components/auth/organization/accept-invitation";
import { OrganizationsSettings } from "@/components/auth/organization/organizations-settings";

import { organizationPlugin } from "./organization-plugin";

describe("organizationPlugin（工厂）", () => {
  it("id 为 core 的 organization", () => {
    expect(organizationPlugin().id).toBe("organization");
  });

  it("注册 acceptInvitation 视图（identity 与本地组件一致）", () => {
    const plugin = organizationPlugin();
    expect(plugin.views?.auth?.acceptInvitation).toBe(AcceptInvitation);
  });

  it("注册 organizations settingsTab，标签使用本地化 organizations 文案", () => {
    const plugin = organizationPlugin();
    expect(plugin.settingsTabs).toHaveLength(1);

    const tab = plugin.settingsTabs?.[0];
    expect(tab?.view).toBe("organizations");
    expect(tab?.component).toBe(OrganizationsSettings);
    // localization 已收窄为 OrganizationLocalization（core 提供默认英文文案）
    expect(typeof plugin.localization.organizations).toBe("string");
    expect(plugin.localization.organizations.length).toBeGreaterThan(0);
  });

  it("默认选项：slug 未覆盖、禁止用户自助建组织（A-02：仅管理端官方 system action）", () => {
    const plugin = organizationPlugin();
    expect(plugin.slug).toBeUndefined();
    // 裁决 9.1-2：租户由管理端开通，普通用户不得自助创建组织
    expect(plugin.allowOrganizationCreation).toBe(false);
    expect(plugin.creatorRole).toBe("owner");
  });

  it("默认启用 teams 与 dynamicAccessControl（与服务端 organization 严格同开）", () => {
    const plugin = organizationPlugin();

    expect(plugin.teams).toBe(true);
    expect(plugin.dynamicAccessControl?.enabled).toBe(true);
    // UI 权限矩阵资源必须与官方 statements 一致
    expect(Object.keys(plugin.dynamicAccessControl?.permissions ?? {})).toEqual([
      "organization",
      "member",
      "invitation",
      "team",
      "apiKey",
      "ac",
    ]);
  });

  it("选项透传：slug: null / allowOrganizationCreation: false / hideSlug", () => {
    const plugin = organizationPlugin({
      slug: null,
      allowOrganizationCreation: false,
      hideSlug: true,
      checkSlug: false,
    });

    expect(plugin.slug).toBeNull();
    expect(plugin.allowOrganizationCreation).toBe(false);
    expect(plugin.hideSlug).toBe(true);
    expect(plugin.checkSlug).toBe(false);
  });

  it("localization 覆盖与 roles 映射透传", () => {
    const plugin = organizationPlugin({
      localization: { organizations: "Teams" },
      roles: { owner: "Boss" },
    });

    expect(plugin.localization.organizations).toBe("Teams");
    expect(plugin.roles?.owner).toBe("Boss");
  });
});
