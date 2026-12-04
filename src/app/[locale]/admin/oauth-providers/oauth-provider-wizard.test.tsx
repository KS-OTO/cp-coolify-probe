/// <reference lib="dom" />

/**
 * 用户故事（issue #17）：外部 OAuth 提供方新增走 4 步向导。
 *
 * - 步骤：① 基础（名称/协议/端点）② 凭据（secret 不回显）③ 范围与映射 ④ 确认；
 * - 前进前校验当前步，回退保留已填值；
 * - 提交失败停留在确认步并展示错误；
 * - 有未保存改动时关闭（按钮 / Esc）需二次确认。
 *
 * 基准串与交互辅助见 test-utils.ts。
 */
import { afterEach, beforeEach, describe, expect, it } from "bun:test";

import {
  checkboxByLabel,
  clickEl,
  comboboxes,
  currentStepTitle,
  dialogContent,
  fill,
  fillBasics,
  findButton,
  goToMapping,
  goToReview,
  lastToast,
  mockCreate,
  mockList,
  mockToastError,
  mockToastSuccess,
  mountLoaded,
  OIDC_DISCOVERY,
  pressEscape,
  q,
  resetHarness,
  selectOption,
  settle,
  TEST_FIXTURE_2,
} from "./test-utils";

beforeEach(resetHarness);

afterEach(() => {
  document.body.innerHTML = "";
});

describe("OAuthProviderPage 4 步向导（步骤指示 / 校验 / 回退）", () => {
  it("新增向导展示 4 步指示，第 1 步不展示密钥，下一步进入凭据", async () => {
    const { container, unmount } = await mountLoaded([]);
    clickEl(findButton(container, "新增 OAuth 提供方"));

    const dialog = dialogContent();
    expect(currentStepTitle()).toContain("基础信息");
    expect(dialog.querySelectorAll("ol li").length).toBe(4);
    expect(dialog.querySelectorAll('li[aria-current="step"]').length).toBe(1);
    expect(q<HTMLInputElement>(dialog, "#provider-id").disabled).toBe(false);
    expect(dialog.querySelector("#provider-discovery")).not.toBeNull();
    expect(dialog.querySelector("#provider-auth-url")).toBeNull();
    expect(dialog.querySelector("#provider-secret")).toBeNull();

    fillBasics();
    clickEl(findButton(dialogContent(), "下一步"));
    expect(currentStepTitle()).toContain("凭据");
    expect(q<HTMLInputElement>(dialogContent(), "#provider-secret").type).toBe("password");
    unmount();
  });

  it("前进/回退保留已填值：回到第 1 步再前进，第 2 步仍有凭据", async () => {
    const { container, unmount } = await mountLoaded([]);
    clickEl(findButton(container, "新增 OAuth 提供方"));
    fillBasics("acme", "Acme SSO");
    clickEl(findButton(dialogContent(), "下一步"));
    fill("#provider-client-id", "acme-client");
    fill("#provider-secret", "acme-secret");

    clickEl(findButton(dialogContent(), "上一步"));
    expect(currentStepTitle()).toContain("基础信息");
    expect(q<HTMLInputElement>(dialogContent(), "#provider-id").value).toBe("acme");
    expect(q<HTMLInputElement>(dialogContent(), "#provider-name").value).toBe("Acme SSO");

    clickEl(findButton(dialogContent(), "下一步"));
    expect(q<HTMLInputElement>(dialogContent(), "#provider-client-id").value).toBe("acme-client");
    expect(q<HTMLInputElement>(dialogContent(), "#provider-secret").value).toBe("acme-secret");
    unmount();
  });

  it("第 1 步校验：必填项逐个拦截，OAuth2 端点必填且拒绝非 https", async () => {
    const { container, unmount } = await mountLoaded([]);
    clickEl(findButton(container, "新增 OAuth 提供方"));

    clickEl(findButton(dialogContent(), "下一步"));
    expect(dialogContent().textContent).toContain("请填写 Provider ID");
    expect(currentStepTitle()).toContain("基础信息");

    fill("#provider-id", "github");
    clickEl(findButton(dialogContent(), "下一步"));
    expect(dialogContent().textContent).toContain("请填写显示名称");

    fill("#provider-name", "GitHub");
    await selectOption(comboboxes()[0], "OAuth2（手动配置）");
    const dialog = dialogContent();
    expect(dialog.querySelector("#provider-discovery")).toBeNull();
    expect(dialog.querySelector("#provider-auth-url")).not.toBeNull();
    expect(dialog.querySelector("#provider-token-url")).not.toBeNull();
    expect(dialog.querySelector("#provider-userinfo-url")).not.toBeNull();

    clickEl(findButton(dialogContent(), "下一步"));
    expect(dialogContent().textContent).toContain("请填写 Authorization URL");
    fill("#provider-auth-url", "http://github.com/login/oauth/authorize");
    fill("#provider-token-url", TEST_FIXTURE_2);
    clickEl(findButton(dialogContent(), "下一步"));
    expect(dialogContent().textContent).toContain("URL 必须以 http(s):// 开头");
    expect(currentStepTitle()).toContain("基础信息");

    fill("#provider-auth-url", "https://github.com/login/oauth/authorize");
    clickEl(findButton(dialogContent(), "下一步"));
    expect(currentStepTitle()).toContain("凭据");
    expect(mockCreate).not.toHaveBeenCalled();
    unmount();
  });

  it("第 3 步要求至少一个唯一字段，通过后确认页展示只读汇总", async () => {
    const { container, unmount } = await mountLoaded([]);
    clickEl(findButton(container, "新增 OAuth 提供方"));
    goToMapping();
    expect(currentStepTitle()).toContain("范围与映射");

    clickEl(checkboxByLabel("邮箱"));
    clickEl(findButton(dialogContent(), "下一步"));
    expect(dialogContent().textContent).toContain("至少选择一个唯一字段");
    expect(currentStepTitle()).toContain("范围与映射");

    clickEl(checkboxByLabel("邮箱"));
    clickEl(findButton(dialogContent(), "下一步"));
    expect(currentStepTitle()).toContain("确认");
    const review = dialogContent().textContent ?? "";
    expect(review).toContain("wecom");
    expect(review).toContain("企业微信");
    expect(review).toContain("OIDC（自动发现）");
    expect(review).toContain("openid, profile, email");
    expect(review).toContain("未填写");
    expect(review).toContain("邮箱");
    unmount();
  });
});

describe("OAuthProviderPage 4 步向导提交", () => {
  it("OIDC 全流程：提交 scopes、自定义 scope、密钥、排序与启停", async () => {
    const { container, unmount } = await mountLoaded([]);
    clickEl(findButton(container, "新增 OAuth 提供方"));
    fillBasics();
    fill("#provider-sort", "7");
    clickEl(q(dialogContent(), "#provider-enabled"));
    clickEl(findButton(dialogContent(), "下一步"));

    fill("#provider-client-id", "wecom-client");
    fill("#provider-secret", "s3cr3t-value");
    clickEl(findButton(dialogContent(), "下一步"));
    fill("#provider-custom-scope", "groups");
    clickEl(findButton(dialogContent(), "添加"));
    expect(dialogContent().textContent).toContain("groups");
    clickEl(findButton(dialogContent(), "下一步"));
    clickEl(findButton(dialogContent(), "提交"));
    await settle();

    expect(mockCreate).toHaveBeenCalledWith({
      providerId: "wecom",
      name: "企业微信",
      type: "oidc",
      clientId: "wecom-client",
      clientSecret: "s3cr3t-value",
      discoveryUrl: OIDC_DISCOVERY,
      enabled: false,
      sortOrder: 7,
      scopes: ["openid", "profile", "email", "groups"],
      supportsRoles: true,
      roleClaim: "roles",
      uniqueFields: ["email"],
      duplicatePolicy: "reject",
    });
    expect(lastToast(mockToastSuccess)).toBe("已创建");
    expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull();
    expect(mockList).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("OAuth2 全流程：提交三个端点且不提交 Discovery URL", async () => {
    const { container, unmount } = await mountLoaded([]);
    clickEl(findButton(container, "新增 OAuth 提供方"));
    await selectOption(comboboxes()[0], "OAuth2（手动配置）");
    fill("#provider-id", "github");
    fill("#provider-name", "GitHub");
    fill("#provider-auth-url", "https://github.com/login/oauth/authorize");
    fill("#provider-token-url", TEST_FIXTURE_2);
    fill("#provider-userinfo-url", "https://api.github.com/user");
    clickEl(findButton(dialogContent(), "下一步"));
    fill("#provider-client-id", "gh-client");
    clickEl(findButton(dialogContent(), "下一步"));
    clickEl(findButton(dialogContent(), "下一步"));
    clickEl(findButton(dialogContent(), "提交"));
    await settle();

    expect(mockCreate).toHaveBeenCalledWith({
      providerId: "github",
      name: "GitHub",
      type: "oauth2",
      clientId: "gh-client",
      enabled: true,
      sortOrder: 0,
      scopes: ["openid", "profile", "email"],
      supportsRoles: true,
      roleClaim: "roles",
      uniqueFields: ["email"],
      duplicatePolicy: "reject",
      authorizationUrl: "https://github.com/login/oauth/authorize",
      tokenUrl: TEST_FIXTURE_2,
      userinfoUrl: "https://api.github.com/user",
    });
    expect(mockCreate.mock.calls[0][0]).not.toHaveProperty("discoveryUrl");
    unmount();
  });

  it("关闭角色能力：选择默认本地角色并随请求提交", async () => {
    const { container, unmount } = await mountLoaded([]);
    clickEl(findButton(container, "新增 OAuth 提供方"));
    goToMapping();
    clickEl(q(dialogContent(), "#provider-supports-roles"));
    await settle(1);
    const dialog = dialogContent();
    expect(q<HTMLElement>(dialog, "#provider-default-role").textContent).toContain("普通用户 (normal-user)");
    await selectOption(comboboxes()[0], "付费用户 (paid-user)");
    clickEl(findButton(dialogContent(), "下一步"));
    clickEl(findButton(dialogContent(), "提交"));
    await settle();

    expect(mockCreate).toHaveBeenCalledWith({
      providerId: "wecom",
      name: "企业微信",
      type: "oidc",
      clientId: "wecom-client",
      discoveryUrl: OIDC_DISCOVERY,
      enabled: true,
      sortOrder: 0,
      scopes: ["openid", "profile", "email"],
      supportsRoles: false,
      roleClaim: "roles",
      defaultLocalRole: "paid-user",
      uniqueFields: ["email"],
      duplicatePolicy: "reject",
    });
    unmount();
  });

  it("角色来源选 none：展示默认角色选择器并提交", async () => {
    const { container, unmount } = await mountLoaded([]);
    clickEl(findButton(container, "新增 OAuth 提供方"));
    goToMapping();
    await selectOption(comboboxes()[0], "none（无角色，需配置默认角色）");
    const dialog = dialogContent();
    expect(q<HTMLElement>(dialog, "#provider-default-role-none").textContent).toContain("普通用户 (normal-user)");
    clickEl(findButton(dialogContent(), "下一步"));
    clickEl(findButton(dialogContent(), "提交"));
    await settle();

    expect(mockCreate).toHaveBeenCalledWith({
      providerId: "wecom",
      name: "企业微信",
      type: "oidc",
      clientId: "wecom-client",
      discoveryUrl: OIDC_DISCOVERY,
      enabled: true,
      sortOrder: 0,
      scopes: ["openid", "profile", "email"],
      supportsRoles: true,
      roleClaim: "none",
      defaultLocalRole: "normal-user",
      uniqueFields: ["email"],
      duplicatePolicy: "reject",
    });
    unmount();
  });

  it("提交失败停留第 4 步并展示服务端错误", async () => {
    const { container, unmount } = await mountLoaded([]);
    clickEl(findButton(container, "新增 OAuth 提供方"));
    goToReview();
    mockCreate.mockResolvedValue({ ok: false, error: { message: "Provider ID 已存在" } });

    clickEl(findButton(dialogContent(), "提交"));
    await settle();

    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(currentStepTitle()).toContain("确认");
    expect(dialogContent().textContent).toContain("Provider ID 已存在");
    expect(lastToast(mockToastError)).toBe("Provider ID 已存在");
    expect(mockToastSuccess).not.toHaveBeenCalled();
    unmount();
  });

  it("提交异常：停留第 4 步并回退通用保存失败文案", async () => {
    const { container, unmount } = await mountLoaded([]);
    clickEl(findButton(container, "新增 OAuth 提供方"));
    goToReview();
    mockCreate.mockRejectedValue(new Error("db down"));

    clickEl(findButton(dialogContent(), "提交"));
    await settle();

    expect(currentStepTitle()).toContain("确认");
    expect(dialogContent().textContent).toContain("保存失败");
    expect(mockCreate).toHaveBeenCalledTimes(1);
    unmount();
  });
});

describe("OAuthProviderPage 4 步向导关闭确认", () => {
  it("无改动取消：直接关闭且不提交", async () => {
    const { container, unmount } = await mountLoaded([]);
    clickEl(findButton(container, "新增 OAuth 提供方"));
    clickEl(findButton(dialogContent(), "取消"));
    await settle(1);

    expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull();
    expect(document.body.querySelector('[data-slot="alert-dialog-content"]')).toBeNull();
    expect(mockCreate).not.toHaveBeenCalled();
    unmount();
  });

  it("有未保存改动取消：需确认；先取消确认保留向导，确认后才关闭", async () => {
    const { container, unmount } = await mountLoaded([]);
    clickEl(findButton(container, "新增 OAuth 提供方"));
    fill("#provider-id", "wecom");

    clickEl(findButton(dialogContent(), "取消"));
    const confirm = q<HTMLElement>(document.body, '[data-slot="alert-dialog-content"]');
    expect(confirm.textContent).toContain("放弃未保存的修改？");
    expect(confirm.textContent).toContain("关闭后修改将丢失");

    clickEl(q(document.body, '[data-slot="alert-dialog-cancel"]'));
    await settle(1);
    expect(document.body.querySelector('[data-slot="alert-dialog-content"]')).toBeNull();
    expect(dialogContent()).not.toBeNull();
    expect(q<HTMLInputElement>(dialogContent(), "#provider-id").value).toBe("wecom");

    clickEl(findButton(dialogContent(), "取消"));
    clickEl(q(document.body, '[data-slot="alert-dialog-action"]'));
    await settle(1);
    expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull();
    expect(mockCreate).not.toHaveBeenCalled();
    unmount();
  });

  it("Esc 关闭：有改动时先弹未保存确认，确认放弃后才关闭", async () => {
    const { container, unmount } = await mountLoaded([]);
    clickEl(findButton(container, "新增 OAuth 提供方"));
    fill("#provider-name", "企业微信");

    pressEscape();
    await settle(1);
    expect(document.body.querySelector('[data-slot="alert-dialog-content"]')?.textContent).toContain(
      "放弃未保存的修改？",
    );
    expect(dialogContent()).not.toBeNull();

    clickEl(q(document.body, '[data-slot="alert-dialog-cancel"]'));
    await settle(1);
    expect(dialogContent()).not.toBeNull();

    pressEscape();
    await settle(1);
    clickEl(q(document.body, '[data-slot="alert-dialog-action"]'));
    await settle(1);
    expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull();
    expect(mockCreate).not.toHaveBeenCalled();
    unmount();
  });

  it("Esc 关闭无改动：直接关闭", async () => {
    const { container, unmount } = await mountLoaded([]);
    clickEl(findButton(container, "新增 OAuth 提供方"));
    pressEscape();
    await settle(1);

    expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull();
    expect(document.body.querySelector('[data-slot="alert-dialog-content"]')).toBeNull();
    unmount();
  });
});
