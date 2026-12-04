/// <reference lib="dom" />

/**
 * A09 系统设置页三组独立表单交互测试
 *
 * 用户故事：作为管理员，我希望分别保存站点信息、安全策略与邮件模板，
 * 一组失败时其它组的输入不丢失。
 *
 * 验收标准：
 * - 页面渲染三个独立表单与三个独立保存按钮
 * - 每组保存只提交本组字段（不夹带其它组）
 * - 一组失败只在本组显示错误，其它组输入保留且可继续保存
 * - 未改动的组不提交（保存按钮禁用且点击无效）
 * - 加载失败可重试
 */
import { describe, it, expect, mock, beforeEach, afterEach } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import { SECURITY_FORM_FIXTURE } from "../../../../../tests/fixtures/system-settings-form";
try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { renderComponent } from "../../../../../tests/fixtures/react-form-harness";
import { createSelectMock, selectProps } from "../../../../../tests/fixtures/select-stub";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
globalThis.matchMedia ??= (query: string) =>
  ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }) as MediaQueryList;

/** 读取结果（三组合集） */
const DEFAULT_FORM = {
  siteName: "Open Template",
  siteDescription: "",
  siteUrl: "",
  siteLogo: "",
  ...SECURITY_FORM_FIXTURE,
};

const mockGet = mock(async () => ({ ok: true, data: DEFAULT_FORM }));
const mockSaveSite = mock(async () => ({ ok: true, data: DEFAULT_FORM }));
const mockSaveSecurity = mock(async () => ({ ok: true, data: DEFAULT_FORM }));
const mockToastSuccess = mock(() => {});
const mockToastError = mock(() => {});

mock.module("@/actions/system-settings", () => ({
  adminGetSystemSettings: mockGet,
  adminUpdateSiteSettings: mockSaveSite,
  adminUpdateSecuritySettings: mockSaveSecurity,
}));

mock.module("@/actions/site-logo", () => ({
  adminUploadSiteLogo: mock(async () => ({ ok: true, data: { url: "/logo.png" } })),
  adminDeleteSiteLogo: mock(async () => ({ ok: true, data: { url: "" } })),
}));

const emptyStorage = {
  masterEnabled: false,
  backends: [],
  routes: { "site-logo": null, avatar: null, document: null, diagnostics: null },
};
mock.module("@/actions/storage-settings", () => ({
  adminGetStorageSettings: mock(async () => ({ ok: true, data: emptyStorage })),
  adminSaveStorageBackend: mock(async () => ({ ok: true, data: {} })),
  adminDeleteStorageBackend: mock(async () => ({ ok: true, data: { deleted: true } })),
  adminSetStorageMaster: mock(async () => ({ ok: true, data: { enabled: true } })),
  adminSetStorageRoute: mock(async () => ({ ok: true, data: {} })),
  adminSetStorageRoutes: mock(async () => ({ ok: true, data: { routes: [] } })),
  adminTestStorageBackend: mock(async () => ({ ok: true, data: { status: "success", message: "ok" } })),
}));

mock.module("@/components/ui/select", createSelectMock);

mock.module("sonner", () => ({ toast: { success: mockToastSuccess, error: mockToastError } }));
mock.module("next/link", () => ({
  default: ({ children, href }: { children?: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
}));
const mockReplace = mock(() => {});
mock.module("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/zh-CN/admin/system",
  useRouter: () => ({ replace: mockReplace }),
}));
mock.module("next-intlayer", () => ({
  useLocale: () => "zh-CN",
  useIntlayer: (key: string) => {
    if (key === "admin-system") {
      return {
        title: "系统设置",
        description: "配置站点品牌、安全策略与系统高级选项",
        tabSite: "站点信息",
        tabSecurity: "账号与安全",
        tabStorage: "对象存储",
        tabAdvanced: "高级",
        advancedTitle: "相关管理入口",
        advancedDescription: "邮件发件人与模板、短信通道、运行状态在独立页面管理。",
        linkEmail: "邮件管理",
        linkSms: "短信通道",
        linkStatus: "运行状态",
        groupSite: "站点信息",
        groupSiteDescription: "站点基础信息与对外展示配置",
        groupSecurity: "安全策略",
        groupSecurityDescription: "登录安全与账号保护策略",
        groupCaptcha: "人机验证",
        groupCaptchaDescription: "注册与登录的 Turnstile 校验",
        groupRegistration: "注册设置",
        groupRegistrationDescription: "是否开放注册与唯一标识",
        groupEmail: "邮件模板",
        groupEmailDescription: "系统邮件发件人与页脚",
        siteName: "站点名称",
        siteDescription: "站点描述",
        siteUrl: "站点地址",
        siteLogo: "站点 Logo",
        siteLogoHint: "建议方形 PNG/JPEG/WebP",
        siteLogoUpload: "上传 Logo",
        siteLogoReplace: "更换 Logo",
        siteLogoRemove: "移除 Logo",
        siteLogoUploadFailed: "Logo 上传失败",
        siteLogoSaved: "站点 Logo 已更新",
        siteLogoRemoved: "站点 Logo 已移除",
        securityTwoFactorRequired: "强制两步验证",
        securitySessionTimeout: "会话超时（分钟）",
        securityMaxLoginAttempts: "最大登录尝试次数",
        captchaEnabled: "启用人机验证",
        captchaProvider: "服务商",
        captchaSiteKey: "Site Key",
        captchaSecret: "Secret Key",
        registrationAllow: "允许新用户注册",
        registrationIdentifier: "账号唯一标识",
        registrationIdentifierEmail: "邮箱",
        registrationIdentifierUsername: "用户名",
        groupLoginMethods: "登录方式",
        groupLoginMethodsDescription: "选择允许的登录方式",
        loginMethodPassword: "邮箱 + 密码",
        loginMethodMagicLink: "邮件魔法链接",
        loginMethodEmailOtp: "邮箱验证码",
        loginMethodAtLeastOneHint: "至少启用一种登录方式",
        emailFromName: "发件人名称",
        emailFromAddress: "发件人地址",
        emailFooterText: "邮件页脚",
        save: "保存",
        saving: "保存中...",
        msgSiteSaved: "站点信息已保存",
        msgSecuritySaved: "安全策略已保存",
        msgEmailSaved: "邮件模板已保存",
        msgSaveFailed: "保存失败，请稍后重试",
        msgLoadFailed: "加载失败，请稍后重试",
        retry: "重试",
      };
    }
    if (key === "semantic") {
      return { "semantic.forbiddenTitle": "暂无权限", "semantic.loading": "加载中..." };
    }
    if (key === "admin-pages") {
      return { "admin-pages.cancel": "取消", "admin-pages.deleting": "处理中..." };
    }
    return {};
  },
}));

const { default: SystemSettingsPage } = await import("./page");

function setInputValue(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

function findButton(root: ParentNode, text: string): HTMLButtonElement {
  const btn = Array.from(root.querySelectorAll("button")).find((b) => b.textContent?.includes(text));
  expect(btn).toBeTruthy();
  return btn as HTMLButtonElement;
}

function saveButton(container: ParentNode, group: "site" | "security"): HTMLButtonElement {
  const btn = container.querySelector<HTMLButtonElement>(`[data-testid="settings-save-${group}"]`);
  expect(btn).not.toBeNull();
  return btn as HTMLButtonElement;
}

/** 点击某组保存按钮触发该组表单提交 */
async function submitGroup(container: ParentNode, group: "site" | "security") {
  await act(async () => {
    saveButton(container, group).click();
  });
}

/** 渲染并等待读取完成 */
async function renderLoaded() {
  const rendered = renderComponent(React.createElement(SystemSettingsPage));
  await act(async () => {});
  return rendered;
}

beforeEach(() => {
  mockGet.mockReset();
  mockSaveSite.mockReset();
  mockSaveSecurity.mockReset();
  mockToastSuccess.mockReset();
  mockToastError.mockReset();
  mockGet.mockResolvedValue({ ok: true, data: DEFAULT_FORM });
  mockSaveSite.mockResolvedValue({ ok: true, data: DEFAULT_FORM });
  mockSaveSecurity.mockResolvedValue({ ok: true, data: DEFAULT_FORM });
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("SystemSettingsPage Tabs 独立表单（A09）", () => {
  it("渲染站点/安全两个独立表单与保存按钮，未改动时全部禁用", async () => {
    const { container, unmount } = await renderLoaded();
    expect(container.querySelector("[data-testid='settings-form-site']")).not.toBeNull();
    expect(container.querySelector("[data-testid='settings-form-security']")).not.toBeNull();
    expect(container.querySelector("[data-testid='settings-form-email']")).toBeNull();
    expect(saveButton(container, "site").disabled).toBe(true);
    expect(saveButton(container, "security").disabled).toBe(true);
    expect(container.querySelector<HTMLInputElement>("#setting-site-name")?.value).toBe("Open Template");
    expect(container.textContent).toContain("高级");
    unmount();
  });

  it("站点组保存只提交本组字段并仅 toast 本组消息", async () => {
    const { container, unmount } = await renderLoaded();
    const siteName = container.querySelector<HTMLInputElement>("#setting-site-name");
    await act(async () => {
      if (siteName) setInputValue(siteName, "  新站点名  ");
    });
    await submitGroup(container, "site");
    expect(mockSaveSite).toHaveBeenCalledTimes(1);
    expect(mockSaveSite).toHaveBeenCalledWith({
      siteName: "  新站点名  ",
      siteDescription: "",
      siteUrl: "",
      siteLogo: "",
    });
    expect(mockSaveSecurity).not.toHaveBeenCalled();
    expect(mockToastSuccess).toHaveBeenCalledWith("站点信息已保存");
    unmount();
  });

  it("安全组保存只提交本组字段（含注册与人机验证）", async () => {
    const { container, unmount } = await renderLoaded();
    const timeout = container.querySelector<HTMLInputElement>("#setting-session-timeout");
    await act(async () => {
      if (timeout) setInputValue(timeout, "30");
    });
    await submitGroup(container, "security");
    expect(mockSaveSecurity).toHaveBeenCalledTimes(1);
    expect(mockSaveSecurity).toHaveBeenCalledWith({
      securityTwoFactorRequired: false,
      securitySessionTimeoutMinutes: 30,
      securitySessionUpdateAgeMinutes: 1440,
      securitySessionFreshMinutes: 15,
      securityMaxLoginAttempts: 5,
      securityLoginWindowMinutes: 15,
      securityPasswordMinLength: 8,
      securityPasswordMaxLength: 128,
      securityPasswordBreachCheck: true,
      securityRequireEmailVerification: true,
      securityAllowChangeEmail: true,
      securityAllowDeleteAccount: true,
      securityTwoFactorEmailOtpEnabled: true,
      securityTwoFactorTrustedDeviceDays: 30,
      securityTwoFactorLockoutAttempts: 10,
      securityTwoFactorLockoutMinutes: 15,
      securityTwoFactorBackupCodes: 10,
      securityTwoFactorAllowPasswordless: true,
      allowRegistration: true,
      registrationIdentifier: "email",
      loginMethods: ["password"],
      securityCaptchaEnabled: false,
      securityCaptchaProvider: "cloudflare-turnstile",
      securityCaptchaSiteKey: "",
      securityCaptchaSecret: "",
      securityCaptchaSecretConfigured: false,
      securityCaptchaEndpoints: ["/sign-up/email", "/sign-in/email", "/request-password-reset"],
    });
    expect(mockSaveSite).not.toHaveBeenCalled();
    expect(mockToastSuccess).toHaveBeenCalledWith("安全策略已保存");
    unmount();
  });

  it("一组失败只标记本组错误，其它组输入保留且可继续保存", async () => {
    mockSaveSite.mockResolvedValue({
      ok: false,
      error: { code: "BAD_REQUEST", message: "站点名称不能为空" },
    });
    const { container, unmount } = await renderLoaded();
    const siteName = container.querySelector<HTMLInputElement>("#setting-site-name");
    const timeout = container.querySelector<HTMLInputElement>("#setting-session-timeout");
    await act(async () => {
      if (siteName) setInputValue(siteName, "");
      if (timeout) setInputValue(timeout, "30");
    });
    await submitGroup(container, "site");
    const siteError = container.querySelector("[data-testid='settings-error-site']");
    expect(siteError?.textContent).toBe("站点名称不能为空");
    // 其它组输入未被清空，且仍可独立保存
    expect(container.querySelector<HTMLInputElement>("#setting-session-timeout")?.value).toBe("30");
    await submitGroup(container, "security");
    expect(mockSaveSecurity).toHaveBeenCalledTimes(1);
    expect(mockToastSuccess).toHaveBeenCalledWith("安全策略已保存");
    expect(mockToastSuccess).not.toHaveBeenCalledWith("站点信息已保存");
    unmount();
  });

  it("保存抛异常时只在本组显示错误提示", async () => {
    mockSaveSite.mockRejectedValue(new Error("boom"));
    const { container, unmount } = await renderLoaded();
    const siteName = container.querySelector<HTMLInputElement>("#setting-site-name");
    await act(async () => {
      if (siteName) setInputValue(siteName, "改过的名字");
    });
    await submitGroup(container, "site");
    expect(container.querySelector("[data-testid='settings-error-site']")?.textContent).toBe("保存失败，请稍后重试");
    expect(mockToastSuccess).not.toHaveBeenCalled();
    expect(mockToastError).not.toHaveBeenCalled();
    unmount();
  });

  it("未改动组不提交：按钮禁用且点击无效", async () => {
    const { container, unmount } = await renderLoaded();
    await submitGroup(container, "site");
    expect(saveButton(container, "site").disabled).toBe(true);
    expect(mockSaveSite).not.toHaveBeenCalled();
    expect(mockSaveSecurity).not.toHaveBeenCalled();
    unmount();
  });

  it("保存成功以返回数据回填本组并重置基线（按钮回到禁用）", async () => {
    mockSaveSite.mockResolvedValue({
      ok: true,
      data: { ...DEFAULT_FORM, siteName: "新站点名" },
    });
    const { container, unmount } = await renderLoaded();
    const siteName = container.querySelector<HTMLInputElement>("#setting-site-name");
    await act(async () => {
      if (siteName) setInputValue(siteName, "  新站点名  ");
    });
    expect(saveButton(container, "site").disabled).toBe(false);
    await submitGroup(container, "site");
    expect(container.querySelector<HTMLInputElement>("#setting-site-name")?.value).toBe("新站点名");
    expect(saveButton(container, "site").disabled).toBe(true);
    unmount();
  });

  it("加载失败显示错误并可重试恢复", async () => {
    mockGet.mockRejectedValueOnce(new Error("boom"));
    const { container, unmount } = renderComponent(React.createElement(SystemSettingsPage));
    await act(async () => {});
    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain("加载失败，请稍后重试");
    await act(async () => {
      findButton(container, "重试").click();
    });
    expect(mockGet).toHaveBeenCalledTimes(2);
    expect(container.querySelector("#setting-site-name")).not.toBeNull();
    unmount();
  });

  it("权限不足显示禁止访问空态（不显示重试）", async () => {
    mockGet.mockResolvedValueOnce({ ok: false, error: { code: "FORBIDDEN", message: "无权限" } });
    const { container, unmount } = renderComponent(React.createElement(SystemSettingsPage));
    await act(async () => {});
    expect(container.textContent).toContain("暂无权限");
    expect(container.textContent).not.toContain("加载失败，请稍后重试");
    unmount();
  });

  it("注册标识下拉切换写回安全组（只影响安全组）", async () => {
    selectProps.length = 0;
    const { container, unmount } = await renderLoaded();
    const target = selectProps.find((p) => typeof p.onValueChange === "function" && p.value === "email");
    expect(target).toBeTruthy();
    await act(async () => {
      (target?.onValueChange as ((v: string) => void) | undefined)?.("username");
    });
    expect(mockSaveSite).not.toHaveBeenCalled();
    await submitGroup(container, "security");
    expect(mockSaveSecurity).toHaveBeenCalledWith(expect.objectContaining({ registrationIdentifier: "username" }));
    unmount();
  });
});
