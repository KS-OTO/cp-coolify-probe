/// <reference lib="dom" />

/**
 * TwoFactorSettings 测试。
 *
 * - 未启用：状态文案 + "启用双因素认证"按钮 → 打开 EnableTwoFactorDialog
 * - 已启用（session.user.twoFactorEnabled）：状态文案 + "禁用双因素认证"按钮 → 打开 DisableTwoFactorDialog
 * - 已启用且 backupCodes 开启：渲染"重新生成备用代码"按钮 → 打开 RegenerateBackupCodesDialog
 * - session 加载中：按钮禁用并渲染 Skeleton
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as realAuthUi from "@better-auth-ui/react";
import { createRoot } from "react-dom/client";

const mockUseAuth = mock(() => ({}));
const mockUseAuthPlugin = mock(() => ({}));
const mockUseSession = mock(() => ({ data: null, isPending: false }));

// 展开真实模块后再覆盖：工厂只列部分导出会让其余命名导入在 ESM 下解析失败
mock.module("@better-auth-ui/react", () => ({
  ...realAuthUi,
  useAuth: mockUseAuth,
  useAuthPlugin: mockUseAuthPlugin,
  useSession: mockUseSession,
}));

mock.module("@/lib/auth/two-factor-plugin", () => ({
  twoFactorPlugin: { id: "twoFactor" },
}));

mock.module("next-intlayer", () => ({
  useIntlayer: () => ({
    "twoFactor.coverageTitle": "两步验证保护哪些登录方式",
    "twoFactor.coverageBody": "两步验证保护「邮箱 + 密码」登录。",
    "twoFactor.coverageBlockedHint": "被拦截时请改用邮箱 + 密码登录。",
    "twoFactor.requiredTitle": "管理员要求启用两步验证",
    "twoFactor.requiredBody": "完成绑定前接口不可用。",
    "twoFactor.requiredSetup": "立即绑定",
  }),
  useLocale: () => ({ locale: "zh-CN" }),
}));

// 子对话框各自的契约单独测试，这里 stub 以断言 open 状态传递。
function dialogStub(testId: string) {
  return ({ open }: { open: boolean; onOpenChange: (open: boolean) => void }) =>
    React.createElement("div", { "data-testid": testId, "data-open": String(open) });
}

mock.module("./enable-two-factor-dialog", () => ({
  EnableTwoFactorDialog: dialogStub("enable-dialog"),
}));

mock.module("./disable-two-factor-dialog", () => ({
  DisableTwoFactorDialog: dialogStub("disable-dialog"),
}));

mock.module("./regenerate-backup-codes-dialog", () => ({
  RegenerateBackupCodesDialog: dialogStub("regenerate-dialog"),
}));

// mock.module 必须在模块加载前注册，故动态导入被测组件。
const { TwoFactorSettings } = await import("./two-factor-settings");

function defaultAuth() {
  return { authClient: { id: "client" } };
}

function twoFactorLocalization() {
  return {
    twoFactor: "双因素认证",
    twoFactorEnabled: "双因素认证已启用",
    twoFactorDisabled: "双因素认证已禁用",
    twoFactorDescription: "通过第二重验证保护您的账户安全。",
    enableTwoFactor: "启用双因素认证",
    disableTwoFactor: "禁用双因素认证",
    regenerateBackupCodes: "重新生成备用代码",
  };
}

function renderSettings() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(TwoFactorSettings));
  });
  return {
    container,
    unmount: () => {
      act(() => {
        root.unmount();
      });
      document.body.removeChild(container);
    },
  };
}

function clickButton(container: HTMLElement, text: string) {
  const buttons = Array.from(container.querySelectorAll("button")) as HTMLButtonElement[];
  const button = buttons.find((node) => node.textContent?.includes(text));
  if (!button) throw new Error(`未找到按钮: ${text}`);
  act(() => {
    button.click();
  });
}

beforeEach(() => {
  mockUseAuth.mockReset();
  mockUseAuthPlugin.mockReset();
  mockUseSession.mockReset();
  mockUseAuth.mockReturnValue(defaultAuth());
  mockUseAuthPlugin.mockReturnValue({
    backupCodes: true,
    localization: twoFactorLocalization(),
  });
  mockUseSession.mockReturnValue({ data: null, isPending: false });
});

describe("TwoFactorSettings", () => {
  it("未启用 → 显示禁用状态与启用按钮，点击打开启用对话框", () => {
    mockUseSession.mockReturnValue({
      data: { user: { id: "u1", name: "张三", twoFactorEnabled: false } },
      isPending: false,
    });
    const { container, unmount } = renderSettings();
    expect(container.textContent).toContain("双因素认证已禁用");
    expect(container.textContent).toContain("启用双因素认证");
    expect(container.querySelector('[data-testid="enable-dialog"]')?.getAttribute("data-open")).toBe("false");
    clickButton(container, "启用双因素认证");
    expect(container.querySelector('[data-testid="enable-dialog"]')?.getAttribute("data-open")).toBe("true");
    unmount();
  });

  it("已启用 → 显示启用状态与禁用按钮，点击打开禁用对话框", () => {
    mockUseSession.mockReturnValue({
      data: { user: { id: "u1", name: "张三", twoFactorEnabled: true } },
      isPending: false,
    });
    const { container, unmount } = renderSettings();
    expect(container.textContent).toContain("双因素认证已启用");
    clickButton(container, "禁用双因素认证");
    expect(container.querySelector('[data-testid="disable-dialog"]')?.getAttribute("data-open")).toBe("true");
    expect(container.querySelector('[data-testid="regenerate-dialog"]')?.getAttribute("data-open")).toBe("false");
    unmount();
  });

  it("已启用且 backupCodes 开启 → 渲染重新生成按钮并打开对话框", () => {
    mockUseSession.mockReturnValue({
      data: { user: { id: "u1", name: "张三", twoFactorEnabled: true } },
      isPending: false,
    });
    const { container, unmount } = renderSettings();
    clickButton(container, "重新生成备用代码");
    expect(container.querySelector('[data-testid="regenerate-dialog"]')?.getAttribute("data-open")).toBe("true");
    unmount();
  });

  it("已启用但 backupCodes 关闭 → 不渲染重新生成按钮", () => {
    mockUseAuthPlugin.mockReturnValue({
      backupCodes: false,
      localization: twoFactorLocalization(),
    });
    mockUseSession.mockReturnValue({
      data: { user: { id: "u1", name: "张三", twoFactorEnabled: true } },
      isPending: false,
    });
    const { container, unmount } = renderSettings();
    expect(container.textContent).not.toContain("重新生成备用代码");
    unmount();
  });

  it("强制策略开启且未绑定 → 显示提示并自动打开启用对话框", async () => {
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      capabilities: { twoFactorRequired: true },
    });
    mockUseSession.mockReturnValue({
      data: { user: { id: "u1", name: "张三", twoFactorEnabled: false } },
      isPending: false,
    });
    const { container, unmount } = renderSettings();
    await act(async () => {});
    expect(container.textContent).toContain("管理员要求启用两步验证");
    expect(container.querySelector('[data-testid="enable-dialog"]')?.getAttribute("data-open")).toBe("true");
    unmount();
  });

  it("session 加载中 → 状态区渲染 Skeleton 且按钮禁用", () => {
    mockUseSession.mockReturnValue({ data: null, isPending: true });
    const { container, unmount } = renderSettings();
    expect(container.querySelector('[data-slot="skeleton"]')).not.toBeNull();
    const button = container.querySelector("button") as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    unmount();
  });
});
