import { getOpenAPIMeta } from "@orpc/openapi";

import { describe, it, expect } from "bun:test";

import {
  oauthContract,
  oauthCreateInputSchema,
  oauthProviderListItemSchema,
  oauthPublicProviderSchema,
  oauthToggleInputSchema,
  oauthUpdateInputSchema,
} from "./oauth";

const validProvider = {
  id: "p1",
  providerId: "google",
  name: "Google",
  type: "oidc",
  clientIdMasked: "abcd***",
  enabled: true,
  sortOrder: 1,
  icon: "network",
};

describe("oauthContract 结构", () => {
  it("包含全部契约路由（含 v2.2 角色规则端点）", () => {
    for (const key of [
      "list",
      "create",
      "update",
      "delete",
      "toggle",
      "publicList",
      "rolesList",
      "rolesSync",
      "rolesUpsert",
      "rolesDelete",
    ]) {
      expect(oauthContract[key as keyof typeof oauthContract], `缺少 ${key}`).toBeDefined();
    }
  });

  it("publicList 路由为 GET /oauth/public-providers（公开端点）", () => {
    expect(getOpenAPIMeta(oauthContract.publicList)?.method).toBe("GET");
    expect(getOpenAPIMeta(oauthContract.publicList)?.path).toBe("/oauth/public-providers");
  });
});

describe("oauthProviderListItemSchema（提供方 DTO）", () => {
  it("安全红线：DTO 不含 clientSecret", () => {
    expect(Object.keys(oauthProviderListItemSchema.shape)).not.toContain("clientSecret");
  });

  it("接受合法提供方", () => {
    expect(oauthProviderListItemSchema.parse(validProvider).clientIdMasked).toBe("abcd***");
  });

  it("type 枚举外拒绝", () => {
    expect(oauthProviderListItemSchema.safeParse({ ...validProvider, type: "saml" }).success).toBe(false);
  });
});

describe("oauthPublicProviderSchema（公开 DTO）", () => {
  it("仅含 id/name/icon", () => {
    expect(Object.keys(oauthPublicProviderSchema.shape).toSorted()).toEqual(["icon", "id", "name"]);
  });
});

describe("oauthCreateInputSchema（新建提供方）", () => {
  it("supportsRoles 为必填显式声明（v2.2）", () => {
    expect(
      oauthCreateInputSchema.safeParse({
        providerId: "github",
        name: "GitHub",
        type: "oauth2",
        clientId: "client-123",
      }).success,
    ).toBe(false);
    expect(
      oauthCreateInputSchema.safeParse({
        providerId: "github",
        name: "GitHub",
        type: "oauth2",
        clientId: "client-123",
        supportsRoles: false,
        defaultLocalRole: "normal-user",
      }).success,
    ).toBe(true);
  });

  it("supportsRoles=false 缺 defaultLocalRole 拒绝（条件必填）", () => {
    expect(
      oauthCreateInputSchema.safeParse({
        providerId: "github",
        name: "GitHub",
        type: "oauth2",
        clientId: "client-123",
        supportsRoles: false,
      }).success,
    ).toBe(false);
    // supportsRoles=true 时 defaultLocalRole 可缺省
    expect(
      oauthCreateInputSchema.safeParse({
        providerId: "github",
        name: "GitHub",
        type: "oauth2",
        clientId: "client-123",
        supportsRoles: true,
      }).success,
    ).toBe(true);
  });

  it("接受合法入参（clientSecret 可选）", () => {
    expect(
      oauthCreateInputSchema.safeParse({
        providerId: "github",
        name: "GitHub",
        type: "oauth2",
        clientId: "client-123",
        supportsRoles: true,
      }).success,
    ).toBe(true);
  });

  it("OIDC 类型接受 discoveryUrl 且必须是 URL", () => {
    expect(
      oauthCreateInputSchema.safeParse({
        providerId: "casdoor",
        name: "Casdoor",
        type: "oidc",
        clientId: "c",
        supportsRoles: true,
        discoveryUrl: "not-a-url",
      }).success,
    ).toBe(false);
    expect(
      oauthCreateInputSchema.safeParse({
        providerId: "casdoor",
        name: "Casdoor",
        type: "oidc",
        clientId: "c",
        supportsRoles: true,
        discoveryUrl: "https://casdoor.example.com",
      }).success,
    ).toBe(true);
  });

  it("空 providerId / name / clientId 拒绝", () => {
    expect(
      oauthCreateInputSchema.safeParse({ providerId: "", name: "a", type: "oidc", clientId: "c", supportsRoles: true })
        .success,
    ).toBe(false);
    expect(
      oauthCreateInputSchema.safeParse({ providerId: "g", name: "", type: "oidc", clientId: "c", supportsRoles: true })
        .success,
    ).toBe(false);
    expect(
      oauthCreateInputSchema.safeParse({ providerId: "g", name: "a", type: "oidc", clientId: "", supportsRoles: true })
        .success,
    ).toBe(false);
  });

  it("sortOrder 为负拒绝", () => {
    expect(
      oauthCreateInputSchema.safeParse({
        providerId: "g",
        name: "a",
        type: "oidc",
        clientId: "c",
        supportsRoles: true,
        sortOrder: -1,
      }).success,
    ).toBe(false);
  });
});

describe("oauthUpdateInputSchema（编辑提供方）", () => {
  it("接受部分可选字段（secret 留空=不变）", () => {
    expect(oauthUpdateInputSchema.safeParse({ id: "p1", name: "New" }).success).toBe(true);
    expect(oauthUpdateInputSchema.safeParse({ id: "p1" }).success).toBe(true);
  });

  it("空 id 拒绝", () => {
    expect(oauthUpdateInputSchema.safeParse({ id: "" }).success).toBe(false);
  });
});

describe("oauthToggleInputSchema（启用/停用）", () => {
  it("需要 id + enabled 布尔", () => {
    expect(oauthToggleInputSchema.safeParse({ id: "p1", enabled: true }).success).toBe(true);
    expect(oauthToggleInputSchema.safeParse({ id: "p1", enabled: "yes" }).success).toBe(false);
  });
});
