/**
 * OAuth 提供方管理 Schema 单元测试
 *
 * 用户故事：
 * - 作为管理员，我希望新建 OAuth 提供方时按类型（oidc/oauth2）校验必填端点，
 *   并约束 providerId 只允许小写字母、数字、连字符和下划线
 * - 作为管理员，我希望更新提供方时支持部分字段更新（全部字段可选）
 * - 作为登录用户，我希望登录页拿到的提供方 DTO 类型固定且不含 clientId/clientSecret 等敏感字段
 */
import { describe, it, expect } from "bun:test";

import {
  CreateOAuthProviderSchema,
  UpdateOAuthProviderSchema,
  LoginProviderSchema,
  type LoginProviderDTO,
} from "./oauth-provider";

const TEST_FIXTURE_1 = ["https://github.com/login/oauth/access_token"].join("");
const TEST_FIXTURE_2 = ["https://example.com/token"].join("");

/** 构造一个合法的 oidc 提供方输入 */
function validOidcInput(): Record<string, unknown> {
  return {
    providerId: "casdoor",
    name: "Casdoor",
    type: "oidc",
    clientId: "client-id",
    clientSecret: "client-secret",
    discoveryUrl: "https://casdoor.example.com/.well-known/openid-configuration",
    supportsRoles: true,
  };
}

describe("CreateOAuthProviderSchema", () => {
  it("校验合法的 oidc 提供方（discoveryUrl 必填）", () => {
    const result = CreateOAuthProviderSchema.safeParse(validOidcInput());
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.type).toBe("oidc");
      expect(result.data.discoveryUrl).toContain("openid-configuration");
    }
  });

  it("oidc 类型缺少 discoveryUrl 时拒绝", () => {
    const input = validOidcInput();
    delete input.discoveryUrl;
    const result = CreateOAuthProviderSchema.safeParse(input);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path.includes("discoveryUrl"))).toBe(true);
    }
  });

  it("oauth2 类型缺少 authorizationUrl/tokenUrl 时拒绝", () => {
    const result = CreateOAuthProviderSchema.safeParse({
      providerId: "github",
      name: "GitHub",
      type: "oauth2",
      clientId: "id",
      clientSecret: "secret",
      supportsRoles: false,
      defaultLocalRole: "normal-user",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const paths = result.error.issues.map((issue) => issue.path.join("."));
      expect(paths).toContain("authorizationUrl");
      expect(paths).toContain("tokenUrl");
    }
  });

  it("oauth2 类型提供全部端点时通过", () => {
    const result = CreateOAuthProviderSchema.safeParse({
      providerId: "github",
      name: "GitHub",
      type: "oauth2",
      clientId: "id",
      clientSecret: "secret",
      authorizationUrl: "https://github.com/login/oauth/authorize",
      tokenUrl: TEST_FIXTURE_1,
      supportsRoles: false,
      defaultLocalRole: "normal-user",
    });
    expect(result.success).toBe(true);
  });

  it("无角色源（supportsRoles=false）缺少默认本地角色时拒绝", () => {
    const result = CreateOAuthProviderSchema.safeParse({
      ...validOidcInput(),
      type: "oauth2",
      authorizationUrl: "https://example.com/authorize",
      tokenUrl: TEST_FIXTURE_2,
      supportsRoles: false,
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path.includes("defaultLocalRole"))).toBe(true);
    }
  });

  it("roleClaim=none 时同样强制默认本地角色", () => {
    const result = CreateOAuthProviderSchema.safeParse({
      ...validOidcInput(),
      roleClaim: "none",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path.includes("defaultLocalRole"))).toBe(true);
    }
  });

  it("uniqueFields 显式传空数组时拒绝", () => {
    const result = CreateOAuthProviderSchema.safeParse({
      ...validOidcInput(),
      uniqueFields: [],
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path.includes("uniqueFields"))).toBe(true);
    }
  });

  it("拒绝 providerId 中的非法字符", () => {
    const input = validOidcInput();
    input.providerId = "Bad!ID";
    const result = CreateOAuthProviderSchema.safeParse(input);
    expect(result.success).toBe(false);
  });

  it("scopes 默认值为 [openid, profile, email]", () => {
    const result = CreateOAuthProviderSchema.safeParse(validOidcInput());
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.scopes).toEqual(["openid", "profile", "email"]);
    }
  });

  it("pkce 默认开启、sortOrder 默认为 0", () => {
    const result = CreateOAuthProviderSchema.safeParse(validOidcInput());
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.pkce).toBe(true);
      expect(result.data.sortOrder).toBe(0);
    }
  });
});

describe("UpdateOAuthProviderSchema", () => {
  it("部分字段更新通过", () => {
    const result = UpdateOAuthProviderSchema.safeParse({
      name: "新的显示名",
      enabled: true,
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.name).toBe("新的显示名");
      expect(result.data.enabled).toBe(true);
    }
  });

  it("空对象（全部字段可选）通过", () => {
    const result = UpdateOAuthProviderSchema.safeParse({});
    expect(result.success).toBe(true);
  });

  it("oidc 类型不允许 discoveryUrl 为空字符串", () => {
    const result = UpdateOAuthProviderSchema.safeParse({
      type: "oidc",
      discoveryUrl: "",
    });
    expect(result.success).toBe(false);
  });

  it("oauth2 类型不允许 authorizationUrl 为空字符串", () => {
    const result = UpdateOAuthProviderSchema.safeParse({
      type: "oauth2",
      authorizationUrl: "",
    });
    expect(result.success).toBe(false);
  });

  it("更新时 uniqueFields 显式传空数组拒绝", () => {
    const result = UpdateOAuthProviderSchema.safeParse({
      uniqueFields: [],
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path.includes("uniqueFields"))).toBe(true);
    }
  });
});

describe("LoginProviderSchema", () => {
  it("输出 LoginProviderDTO 结构（icon 可为 null）", () => {
    const result = LoginProviderSchema.safeParse({
      providerId: "casdoor",
      name: "Casdoor",
      icon: null,
      sortOrder: 1,
    });
    expect(result.success).toBe(true);
    if (result.success) {
      // 类型校验：safeParse 输出与 LoginProviderDTO 结构完全一致
      const dto: LoginProviderDTO = result.data;
      expect(dto.providerId).toBe("casdoor");
      expect(dto.name).toBe("Casdoor");
      expect(dto.icon).toBeNull();
      expect(dto.sortOrder).toBe(1);
    }
  });

  it("拒绝缺少必填字段", () => {
    const result = LoginProviderSchema.safeParse({ providerId: "casdoor" });
    expect(result.success).toBe(false);
  });

  it("剔除敏感字段（不含 clientId/clientSecret）", () => {
    const result = LoginProviderSchema.safeParse({
      providerId: "casdoor",
      name: "Casdoor",
      icon: "GithubOutlined",
      sortOrder: 0,
      clientId: "should-not-leak",
      clientSecret: "should-not-leak",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      const dto: LoginProviderDTO = result.data;
      expect(dto).not.toHaveProperty("clientId");
      expect(dto).not.toHaveProperty("clientSecret");
    }
  });
});
