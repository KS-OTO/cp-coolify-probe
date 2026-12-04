/// <reference lib="dom" />

/**
 * 向导第 4 步（确认页）的只读汇总。
 *
 * 重点锁死密钥不以任何形式回显：只显示「未填写 / 已填写 / 保持不变 / 将替换」。
 */
import { afterEach, describe, expect, it } from "bun:test";

import { EMPTY_PROVIDER_FORM, toEditForm, type ProviderForm, type ProviderItem } from "./oauth-provider-form";
import { WizardReviewStep } from "./oauth-wizard-review";
import { PROVIDER_NO_ROLES, PROVIDER_ROLE_CAPABLE, renderElement } from "./test-utils";

const ROLE_CAPABLE_ITEM: ProviderItem = {
  ...PROVIDER_ROLE_CAPABLE,
  type: "oidc",
  roleClaim: "roles",
};

const NO_ROLES_ITEM: ProviderItem = {
  ...PROVIDER_NO_ROLES,
  type: "oauth2",
  roleClaim: "none",
};

/** 渲染确认步并返回容器文本 */
function reviewText(form: ProviderForm): string {
  const view = renderElement(<WizardReviewStep form={form} onChange={() => {}} />);
  const text = view.container.textContent ?? "";
  view.unmount();
  return text;
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("WizardReviewStep 密钥状态", () => {
  it("新建且未填密钥 → 未填写，且不回显明文", () => {
    const text = reviewText({ ...EMPTY_PROVIDER_FORM });
    expect(text).toContain("未填写");
    expect(text).not.toContain("已填写");
  });

  it("新建且已填密钥 → 已填写，且不展示明文", () => {
    const text = reviewText({ ...EMPTY_PROVIDER_FORM, clientSecret: "top-secret" });
    expect(text).toContain("已填写");
    expect(text).not.toContain("top-secret");
  });

  it("编辑态留空 → 保持不变（未重新填写）", () => {
    const text = reviewText(toEditForm(ROLE_CAPABLE_ITEM));
    expect(text).toContain("保持不变（未重新填写）");
  });

  it("编辑态填写 → 将替换为新密钥，且不展示明文", () => {
    const text = reviewText({ ...toEditForm(ROLE_CAPABLE_ITEM), clientSecret: "rotated-secret" });
    expect(text).toContain("将替换为新密钥");
    expect(text).not.toContain("rotated-secret");
  });
});

describe("WizardReviewStep 基础与映射汇总", () => {
  it("OIDC 展示 discovery，不展示手动端点", () => {
    const text = reviewText(toEditForm(ROLE_CAPABLE_ITEM));
    expect(text).toContain("https://casdoor.example.com/.well-known/openid-configuration");
    expect(text).not.toContain("Authorization URL");
  });

  it("OAuth2 展示三个手动端点与 scope/唯一字段汇总", () => {
    const text = reviewText(toEditForm(NO_ROLES_ITEM));
    expect(text).toContain("https://accounts.google.com/o/oauth2/v2/auth");
    expect(text).toContain("https://openidconnect.googleapis.com/v1/userinfo");
    expect(text).toContain("openid");
    expect(text).toContain("邮箱");
  });

  it("无角色源时展示默认本地角色", () => {
    const text = reviewText(toEditForm(NO_ROLES_ITEM));
    expect(text).toContain("normal-user");
  });

  it("roleClaim=none 时同样展示默认本地角色", () => {
    const text = reviewText({
      ...toEditForm(ROLE_CAPABLE_ITEM),
      roleClaim: "none",
      defaultLocalRole: "paid-user",
    });
    expect(text).toContain("paid-user");
  });
});
