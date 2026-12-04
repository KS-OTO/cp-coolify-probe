/// <reference lib="dom" />

/**
 * AuthDataProvider 装配测试。
 *
 * 用户故事（#90/#91）：AuthProvider 收到 avatar 上传/删除装配（Server Action
 * 结果转抛错误）、navigate 做 locale 前缀与外域防御、children 正常渲染。
 * 迁移到 better-auth-ui 1.7.32 后补充：插件注册、basePaths、ErrorToaster 挂载。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

import * as realAuthUi from "@better-auth-ui/react";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register({ url: "http://localhost/" });
} catch {
  /* 已注册（--isolate 独立运行时由此自注册 DOM） */
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

// happy-dom 注册后再加载 react-dom/client（模块加载时即探测 DOM 能力）
const { createRoot } = await import("react-dom/client");

const mockUploadAction = mock(
  async (_file: File): Promise<{ ok: boolean; data?: { url: string }; error?: { code: string; message: string } }> => ({
    ok: true,
    data: { url: "/api/uploads/a.webp" },
  }),
);
const mockDeleteAction = mock(
  async (): Promise<{ ok: boolean; data?: { url: string }; error?: { code: string; message: string } }> => ({
    ok: true,
    data: { url: "" },
  }),
);
const mockRouterReplace = mock(() => {});
const mockRouterPush = mock(() => {});
const mockSetPreference = mock(() => {});

let capturedProviderProps: Record<string, unknown> = {};
let mockPathname = "/dashboard/settings";

mock.module("next/navigation", () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({ replace: mockRouterReplace, push: mockRouterPush }),
  redirect: () => {},
}));
mock.module("next-intlayer", () => ({
  useLocale: () => ({ locale: "zh-CN" }),
  useIntlayer: (key: string) =>
    key === "auth-flows"
      ? {
          "profile.bioLabel": "个人简介",
          "profile.bioTooLong": "个人简介最多 {{max}} 字",
        }
      : {},
}));
mock.module("@/components/theme-provider", () => ({
  useTheme: () => ({ preference: "light", setPreference: mockSetPreference }),
}));
mock.module("@/lib/auth/client", () => ({
  authClient: { id: "client" },
}));
mock.module("@/lib/auth/last-login-method-plugin", () => ({
  lastLoginMethodPlugin: () => ({ id: "last-login-method" }),
}));
mock.module("@/lib/auth/magic-link-plugin", () => ({
  magicLinkPlugin: (options?: unknown) => ({ id: "magic-link", options }),
}));
mock.module("@/lib/auth/multi-session-plugin", () => ({
  multiSessionPlugin: (options?: unknown) => ({ id: "multi-session", options }),
}));
mock.module("@/lib/auth/delete-user-plugin", () => ({
  deleteUserPlugin: (options?: unknown) => ({ id: "delete-user", options }),
}));
mock.module("@/lib/auth/two-factor-plugin", () => ({
  twoFactorPlugin: (options?: unknown) => ({ id: "two-factor", options }),
}));
mock.module("@/lib/auth/api-key-plugin", () => ({
  apiKeyPlugin: (options: unknown) => ({ id: "api-key", options }),
}));
mock.module("@/lib/auth/organization-plugin", () => ({
  organizationPlugin: (options?: unknown) => ({
    id: "organization",
    options,
    viewPaths: {
      settings: { organizations: "organizations" },
      organization: { settings: "settings", people: "people", teams: "teams", roles: "roles" },
    },
  }),
}));
mock.module("@/lib/auth/theme-plugin", () => ({
  themePlugin: (options: unknown) => ({ id: "theme", options }),
}));
mock.module("@/actions/uploads", () => ({
  uploadAvatarAction: (file: File) => mockUploadAction(file),
  deleteAvatarAction: () => mockDeleteAction(),
}));
// 展开真实模块后再覆盖：工厂只列部分导出会让其余命名导入在 ESM 下解析失败
mock.module("@better-auth-ui/react", () => ({
  ...realAuthUi,
  AuthProvider: (props: Record<string, unknown>) => {
    capturedProviderProps = props;
    return React.createElement("div", { "data-testid": "auth-provider" }, props.children as React.ReactNode);
  },
  useSession: () => ({ data: null, isPending: false }),
}));
mock.module("@/components/auth/error-toaster", () => ({
  ErrorToaster: () => React.createElement("div", { "data-testid": "error-toaster" }),
}));

const { AuthDataProvider } = await import("./auth-data-provider");

/** 能力面夹具（契约 3；与 W1 `getAuthCapabilities()` 形状一致） */
const READY_CAPABILITIES = {
  emailDeliveryReady: true,
  emailVerificationRequired: true,
  magicLinkEnabled: true,
  deleteVerificationEnabled: true,
  changeEmailEnabled: true,
  emailOtpEnabled: true,
  twoFactorMethods: ["totp"] as Array<"totp" | "otp">,
};

/** 渲染装配组件并 flush 副作用 */
async function renderProvider(props?: { socialProviders?: string[]; capabilities?: Record<string, unknown> }) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      React.createElement(AuthDataProvider, {
        ...(props?.socialProviders ? { socialProviders: props.socialProviders } : {}),
        ...(props?.capabilities ? { capabilities: props.capabilities } : {}),
        children: React.createElement("div", { "data-testid": "child" }),
      } as never),
    );
    await Promise.resolve();
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

type CapturedPlugin = { id: string; options?: Record<string, unknown> };

describe("AuthDataProvider 装配", () => {
  beforeEach(() => {
    capturedProviderProps = {};
    mockPathname = "/dashboard/settings";
    mockRouterPush.mockClear();
    mockRouterReplace.mockClear();
    mockSetPreference.mockClear();
    mockUploadAction.mockClear();
    mockDeleteAction.mockClear();
    mockUploadAction.mockImplementation(async () => ({ ok: true, data: { url: "/api/uploads/a.webp" } }));
    mockDeleteAction.mockImplementation(async () => ({ ok: true, data: { url: "" } }));
  });

  it("渲染 AuthProvider、ErrorToaster 与 children（未传 socialProviders 走稳定默认）", async () => {
    const { container, unmount } = await renderProvider();
    expect(container.querySelector("[data-testid='auth-provider']")).not.toBeNull();
    expect(container.querySelector("[data-testid='child']")).not.toBeNull();
    expect(container.querySelector("[data-testid='error-toaster']")).not.toBeNull();
    expect(capturedProviderProps.avatar).toBeDefined();
    // additionalFields 的 validate 箭头：超长 bio 抛错、正常值放行
    const fields = capturedProviderProps.additionalFields as {
      validate: (value: unknown) => void;
    }[];
    expect(() => fields[0].validate("x".repeat(501))).toThrow("个人简介最多 500 字");
    expect(() => fields[0].validate("正常简介")).not.toThrow();
    unmount();
  });

  it("basePaths / redirectTo / 密码策略 / socialProviders 透传", async () => {
    const { unmount } = await renderProvider({ socialProviders: ["google", "github"] });
    expect(capturedProviderProps.basePaths).toEqual({
      settings: "/dashboard/settings",
      organization: "/dashboard/organization",
    });
    expect(capturedProviderProps.redirectTo).toBe("/zh-CN/dashboard");
    expect(capturedProviderProps.emailAndPassword).toEqual({
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      // 未注入能力 → 保守未就绪（A-01 落点仍由服务端会话决定，不猜 env）
      requireEmailVerification: false,
      rememberMe: false,
    });
    expect(capturedProviderProps.capabilities).toEqual({
      emailDeliveryReady: false,
      emailVerificationRequired: false,
      loginMethods: ["password"],
      passwordLoginEnabled: true,
      magicLinkEnabled: false,
      emailOtpEnabled: false,
      deleteVerificationEnabled: false,
      changeEmailEnabled: false,
      twoFactorMethods: ["totp"],
      twoFactorTrustDeviceDays: 30,
      passwordMinLength: 8,
      passwordMaxLength: 128,
      rememberMe: false,
      captchaReady: false,
      captchaSiteKey: "",
      registrationIdentifier: "email",
      allowRegistration: true,
      twoFactorRequired: false,
    });
    expect(capturedProviderProps.socialProviders).toEqual(["google", "github"]);
    unmount();
  });

  it("注册全部视图插件（顺序稳定、api-key 档位与组织开关）", async () => {
    const { unmount } = await renderProvider({ capabilities: READY_CAPABILITIES });
    const plugins = capturedProviderProps.plugins as CapturedPlugin[];
    expect(plugins.map((plugin) => plugin.id)).toEqual([
      "admin",
      "sso",
      "username",
      "deviceAuthorization",
      "passkey",
      "phoneNumber",
      "emailOtp",
      "last-login-method",
      "magic-link",
      "multi-session",
      "two-factor",
      "delete-user",
      "api-key",
      "organization",
      "theme",
      "oauthProvider",
    ]);
    const apiKey = plugins.find((plugin) => plugin.id === "api-key");
    expect(apiKey?.options?.organization).toBe(true);
    expect(apiKey?.options?.configurations).toEqual([
      { id: "default", label: "Default", organization: false },
      { id: "organization", label: "Organization", organization: true },
    ]);
    expect(apiKey?.options?.keyExpiration).toEqual({
      intervals: [90, 180, 365],
      defaultInterval: 90,
      allowNever: false,
    });
    unmount();
  });

  it("organization 插件从 pathname 解析 slug（@ 前缀剥离）", async () => {
    mockPathname = "/dashboard/organization/@acme/settings";
    const { unmount } = await renderProvider();
    const plugins = capturedProviderProps.plugins as CapturedPlugin[];
    const organization = plugins.find((plugin) => plugin.id === "organization");
    expect(organization?.options?.slug).toBe("acme");
    expect(organization?.options?.slugPrefix).toBe("@");
    unmount();
  });

  it("非组织路由 → organization slug 为 null", async () => {
    const { unmount } = await renderProvider();
    const plugins = capturedProviderProps.plugins as CapturedPlugin[];
    const organization = plugins.find((plugin) => plugin.id === "organization");
    expect(organization?.options?.slug).toBeNull();
    unmount();
  });

  it("能力面驱动装配：邮件可投递时镜像 requireEmailVerification 并注册 magic-link（A-01/A-41）", async () => {
    const { unmount } = await renderProvider({ capabilities: READY_CAPABILITIES });
    expect(capturedProviderProps.emailAndPassword).toMatchObject({ requireEmailVerification: true });
    const plugins = capturedProviderProps.plugins as CapturedPlugin[];
    expect(plugins.map((plugin) => plugin.id)).toContain("magic-link");
    const twoFactor = plugins.find((plugin) => plugin.id === "two-factor");
    expect(twoFactor?.options?.enrollmentMethods).toEqual(["totp"]);
    const deleteUser = plugins.find((plugin) => plugin.id === "delete-user");
    expect(deleteUser?.options?.sendDeleteAccountVerification).toBe(true);
    unmount();
  });

  it("邮件不可投递时不注册 magic-link、不宣称要求邮箱验证（A-41 假能力防线）", async () => {
    const { unmount } = await renderProvider({
      capabilities: {
        emailDeliveryReady: false,
        emailVerificationRequired: false,
        magicLinkEnabled: false,
        deleteVerificationEnabled: false,
        changeEmailEnabled: false,
        twoFactorMethods: [],
      },
    });
    const plugins = capturedProviderProps.plugins as CapturedPlugin[];
    expect(plugins.map((plugin) => plugin.id)).not.toContain("magic-link");
    expect(capturedProviderProps.emailAndPassword).toMatchObject({ requireEmailVerification: false });
    expect(plugins.find((plugin) => plugin.id === "delete-user")?.options?.sendDeleteAccountVerification).toBe(false);
    // 未声明 totp 时按服务端唯一事实收紧，不放开邮件码
    expect(plugins.find((plugin) => plugin.id === "two-factor")?.options?.enrollmentMethods).toEqual(["totp"]);
    unmount();
  });

  it("组织 slug 三态：无 @ 段的组织视图 → 不传 slug（active organization）", async () => {
    mockPathname = "/dashboard/organization/settings";
    const { unmount } = await renderProvider();
    const organization = (capturedProviderProps.plugins as CapturedPlugin[]).find(
      (plugin) => plugin.id === "organization",
    );
    expect(organization?.options && "slug" in (organization.options as object)).toBe(false);
    unmount();
  });

  it("组织 slug 三态：@slug 段 → 去前缀字符串；未知段 → null（不把视图段当 slug）", async () => {
    mockPathname = "/dashboard/organization/@acme/people";
    const first = await renderProvider();
    const withSlug = (capturedProviderProps.plugins as CapturedPlugin[]).find((plugin) => plugin.id === "organization");
    expect(withSlug?.options?.slug).toBe("acme");
    first.unmount();

    mockPathname = "/dashboard/organization/bogus";
    const second = await renderProvider();
    const unknown = (capturedProviderProps.plugins as CapturedPlugin[]).find((plugin) => plugin.id === "organization");
    expect(unknown?.options?.slug).toBeNull();
    second.unmount();
  });

  it("个人空间路由 → organization slug 为 null（不泄漏 session active organization）", async () => {
    mockPathname = "/dashboard/settings/account";
    const { unmount } = await renderProvider();
    const organization = (capturedProviderProps.plugins as CapturedPlugin[]).find(
      (plugin) => plugin.id === "organization",
    );
    expect(organization?.options?.slug).toBeNull();
    unmount();
  });

  it("avatar.upload 装配：Action 成功 → 返回 URL；失败 → 抛业务消息", async () => {
    await renderProvider();
    const avatar = capturedProviderProps.avatar as {
      upload: (file: File) => Promise<string>;
      delete: () => Promise<void>;
    };
    const file = new File([new Uint8Array([1])], "a.png", { type: "image/png" });
    await expect(avatar.upload(file)).resolves.toBe("/api/uploads/a.webp");

    mockUploadAction.mockImplementation(async () => ({
      ok: false,
      error: { code: "VALIDATION_ERROR", message: "不支持的文件类型" },
    }));
    await expect(avatar.upload(file)).rejects.toThrow("不支持的文件类型");
  });

  it("avatar.delete 装配：失败 → 抛业务消息；成功 → 静默", async () => {
    await renderProvider();
    const avatar = capturedProviderProps.avatar as { delete: () => Promise<void> };
    await expect(avatar.delete()).resolves.toBeUndefined();
    mockDeleteAction.mockImplementation(async () => ({
      ok: false,
      error: { code: "INTERNAL_ERROR", message: "头像删除失败，请重试" },
    }));
    await expect(avatar.delete()).rejects.toThrow("头像删除失败，请重试");
  });

  it("navigate：补 locale 前缀、拒绝外域、replace/push 分流", async () => {
    const { unmount } = await renderProvider();
    const navigate = capturedProviderProps.navigate as (o: { to: string; replace?: boolean }) => void;

    navigate({ to: "/dashboard" });
    expect(mockRouterPush).toHaveBeenCalledWith("/zh-CN/dashboard");

    navigate({ to: "/zh-CN/dashboard", replace: true });
    expect(mockRouterReplace).toHaveBeenCalledWith("/zh-CN/dashboard");

    navigate({ to: "//evil.example" });
    expect(mockRouterPush).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("主题插件桥接：setTheme 透传至 ThemeProvider 偏好", async () => {
    const { unmount } = await renderProvider();
    const plugins = capturedProviderProps.plugins as CapturedPlugin[];
    const themePluginEntry = plugins.find((plugin) => plugin.id === "theme");
    expect(themePluginEntry).toBeDefined();
    expect(themePluginEntry?.options?.theme).toBe("light");
    expect(themePluginEntry?.options?.themes).toEqual(["system", "light", "dark"]);
    const setTheme = themePluginEntry?.options?.setTheme as (theme: string) => void;
    setTheme("dark");
    expect(mockSetPreference).toHaveBeenCalledWith("dark");
    unmount();
  });
});
