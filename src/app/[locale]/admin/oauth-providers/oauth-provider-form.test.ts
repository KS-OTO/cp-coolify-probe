import { describe, expect, it } from "bun:test";

import {
  EMPTY_PROVIDER_FORM,
  findInvalidStep,
  isFormDirty,
  toEditForm,
  toSaveValues,
  validateStep,
  type ProviderForm,
  type ProviderItem,
  type WizardStepMessages,
} from "./oauth-provider-form";

const MESSAGES: WizardStepMessages = {
  providerIdRequired: "providerId required",
  providerNameRequired: "name required",
  clientIdRequired: "clientId required",
  discoveryUrlRequired: "discovery required",
  authorizationUrlRequired: "authorization required",
  tokenUrlRequired: "token required",
  urlSchemeInvalid: "https only",
  defaultLocalRoleRequired: "default role required",
  uniqueFieldsRequired: "unique field required",
};

const PROVIDER: ProviderItem = {
  id: "row-1",
  providerId: "casdoor",
  name: "Casdoor",
  type: "oidc",
  clientId: "client-1",
  clientSecretMasked: "••••",
  discoveryUrl: "https://sso.example.com/.well-known/openid-configuration",
  authorizationUrl: null,
  tokenUrl: null,
  userinfoUrl: null,
  enabled: true,
  sortOrder: 2,
  scopes: ["openid", "email"],
  supportsRoles: true,
  roleClaim: "roles",
  defaultLocalRole: null,
  uniqueFields: ["email"],
  duplicatePolicy: "reject",
  createdAt: "2026-01-01T00:00:00.000Z",
};

const VALID_FORM: ProviderForm = {
  ...toEditForm(PROVIDER),
  name: "Casdoor",
  providerId: "casdoor",
};

describe("oauth-provider-form validateStep", () => {
  it("第 1 步校验 Provider ID / 名称 / OIDC 发现端点", () => {
    expect(validateStep(1, { ...VALID_FORM, providerId: "  " }, MESSAGES)).toBe("providerId required");
    expect(validateStep(1, { ...VALID_FORM, name: "" }, MESSAGES)).toBe("name required");
    expect(validateStep(1, { ...VALID_FORM, discoveryUrl: "" }, MESSAGES)).toBe("discovery required");
    expect(validateStep(1, VALID_FORM, MESSAGES)).toBeNull();
  });

  it("第 1 步 OAuth2 需要授权与令牌端点，且端点必须 https", () => {
    const oauth2: ProviderForm = { ...VALID_FORM, type: "oauth2" };
    expect(validateStep(1, oauth2, MESSAGES)).toBe("authorization required");
    expect(validateStep(1, { ...oauth2, authorizationUrl: "https://a.example.com/auth" }, MESSAGES)).toBe(
      "token required",
    );
    expect(
      validateStep(
        1,
        {
          ...oauth2,
          authorizationUrl: "http://a.example.com/auth",
          tokenUrl: "https://a.example.com/token",
        },
        MESSAGES,
      ),
    ).toBe("https only");
    expect(
      validateStep(
        1,
        {
          ...oauth2,
          authorizationUrl: "https://a.example.com/auth",
          tokenUrl: "https://a.example.com/token",
          userinfoUrl: "http://a.example.com/me",
        },
        MESSAGES,
      ),
    ).toBe("https only");
    expect(
      validateStep(
        1,
        {
          ...oauth2,
          authorizationUrl: "https://a.example.com/auth",
          tokenUrl: "https://a.example.com/token",
        },
        MESSAGES,
      ),
    ).toBeNull();
  });

  it("第 2 步只要求 Client ID（secret 可空）", () => {
    expect(validateStep(2, { ...VALID_FORM, clientId: "" }, MESSAGES)).toBe("clientId required");
    expect(validateStep(2, { ...VALID_FORM, clientSecret: "" }, MESSAGES)).toBeNull();
  });

  it("第 3 步要求唯一字段，并在无角色源时要求默认本地角色", () => {
    expect(validateStep(3, { ...VALID_FORM, uniqueFields: [] }, MESSAGES)).toBe("unique field required");
    expect(validateStep(3, { ...VALID_FORM, supportsRoles: false, defaultLocalRole: "" }, MESSAGES)).toBe(
      "default role required",
    );
    expect(
      validateStep(3, { ...VALID_FORM, supportsRoles: false, defaultLocalRole: "normal-user" }, MESSAGES),
    ).toBeNull();
    expect(validateStep(3, { ...VALID_FORM, roleClaim: "none", defaultLocalRole: "" }, MESSAGES)).toBe(
      "default role required",
    );
    expect(validateStep(3, VALID_FORM, MESSAGES)).toBeNull();
  });

  it("第 4 步无校验", () => {
    expect(validateStep(4, { ...VALID_FORM, providerId: "" }, MESSAGES)).toBeNull();
  });
});

describe("oauth-provider-form findInvalidStep", () => {
  it("返回首个失败步骤与文案", () => {
    expect(findInvalidStep({ ...VALID_FORM, name: "" }, MESSAGES)).toEqual({
      step: 1,
      message: "name required",
    });
    expect(findInvalidStep({ ...VALID_FORM, uniqueFields: [] }, MESSAGES)).toEqual({
      step: 3,
      message: "unique field required",
    });
    expect(findInvalidStep(VALID_FORM, MESSAGES)).toBeNull();
  });
});

describe("oauth-provider-form toSaveValues", () => {
  it("编辑态 secret 留空不提交，填写后提交以轮换密钥", () => {
    const blank = toSaveValues({ ...VALID_FORM, clientSecret: "  " });
    expect(blank).not.toHaveProperty("clientSecret");
    const rotated = toSaveValues({ ...VALID_FORM, clientSecret: " new-secret " });
    expect(rotated.clientSecret).toBe("new-secret");
  });

  it("始终提交 scopes（去空白并过滤空项）", () => {
    const values = toSaveValues({ ...VALID_FORM, scopes: [" openid ", "", "email"] });
    expect(values.scopes).toEqual(["openid", "email"]);
  });

  it("OIDC 提交发现端点，OAuth2 提交三个端点", () => {
    expect(toSaveValues(VALID_FORM).discoveryUrl).toBe("https://sso.example.com/.well-known/openid-configuration");
    const oauth2 = toSaveValues({
      ...VALID_FORM,
      type: "oauth2",
      authorizationUrl: "https://a.example.com/auth",
      tokenUrl: "https://a.example.com/token",
      userinfoUrl: "",
    });
    expect(oauth2.discoveryUrl).toBeUndefined();
    expect(oauth2.authorizationUrl).toBe("https://a.example.com/auth");
    expect(oauth2.tokenUrl).toBe("https://a.example.com/token");
    expect(oauth2.userinfoUrl).toBeUndefined();
  });

  it("仅在无角色源时提交默认本地角色", () => {
    expect(toSaveValues(VALID_FORM)).not.toHaveProperty("defaultLocalRole");
    expect(toSaveValues({ ...VALID_FORM, roleClaim: "none" }).defaultLocalRole).toBe("normal-user");
    expect(toSaveValues({ ...VALID_FORM, supportsRoles: false }).defaultLocalRole).toBe("normal-user");
  });

  it("排序权重非法回退 0，始终提交 duplicatePolicy=reject", () => {
    expect(toSaveValues({ ...VALID_FORM, sortOrder: "abc" }).sortOrder).toBe(0);
    expect(toSaveValues({ ...VALID_FORM, sortOrder: "7" }).sortOrder).toBe(7);
    expect(toSaveValues(VALID_FORM).duplicatePolicy).toBe("reject");
  });
});

describe("oauth-provider-form toEditForm / isFormDirty", () => {
  it("编辑回填 secret 为空、保留 scopes，未知类型回退 oidc", () => {
    const form = toEditForm({ ...PROVIDER, type: "saml", scopes: ["openid"] });
    expect(form.clientSecret).toBe("");
    expect(form.scopes).toEqual(["openid"]);
    expect(form.type).toBe("oidc");
    expect(form.discoveryUrl).toBe(PROVIDER.discoveryUrl);
  });

  it("未修改的编辑表单与新建默认表单都不算脏", () => {
    expect(isFormDirty(toEditForm(PROVIDER))).toBe(false);
    expect(isFormDirty({ ...EMPTY_PROVIDER_FORM, open: true })).toBe(false);
  });

  it("字段或 scopes 变化算脏，数组顺序变化不算脏", () => {
    expect(isFormDirty({ ...toEditForm(PROVIDER), name: "Renamed" })).toBe(true);
    expect(isFormDirty({ ...toEditForm(PROVIDER), scopes: ["email", "openid"] })).toBe(false);
    expect(isFormDirty({ ...toEditForm(PROVIDER), scopes: ["openid"] })).toBe(true);
    expect(isFormDirty({ ...toEditForm(PROVIDER), uniqueFields: ["id"] })).toBe(true);
    expect(isFormDirty({ ...toEditForm(PROVIDER), clientSecret: "typed" })).toBe(true);
  });
});
