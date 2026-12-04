/// <reference lib="dom" />

/**
 * BackupCodes 测试。
 *
 * - 渲染全部备用代码与说明文案
 * - 复制 → navigator.clipboard.writeText(格式化文本) + toast 成功
 * - 剪贴板拒绝（非安全上下文/用户拒绝）→ toast 复制失败提示
 * - 下载 → downloadTextFile(文本, "backup-codes.txt")
 * - 打印 → printTextFile(文本)
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as realCore from "@better-auth-ui/core";
import * as realAuthUi from "@better-auth-ui/react";
import { createRoot } from "react-dom/client";

const mockUseAuth = mock(() => ({}));
const mockUseAuthPlugin = mock(() => ({}));
const mockWriteText = mock(() => Promise.resolve());
const mockToastSuccess = mock(() => {});
const mockToastError = mock(() => {});
const mockDownload = mock(() => {});
const mockPrint = mock(() => {});
const mockFormat = mock(() => "FORMATTED");

// 展开真实模块后再覆盖：工厂只列部分导出会让其余命名导入在 ESM 下解析失败
mock.module("@better-auth-ui/react", () => ({
  ...realAuthUi,
  useAuth: mockUseAuth,
  useAuthPlugin: mockUseAuthPlugin,
}));

mock.module("@/lib/auth/two-factor-plugin", () => ({
  twoFactorPlugin: { id: "twoFactor" },
}));

mock.module("@better-auth-ui/core", () => ({
  ...realCore,
  downloadTextFile: mockDownload,
  formatBackupCodesText: mockFormat,
  printTextFile: mockPrint,
}));

mock.module("sonner", () => ({
  toast: { success: mockToastSuccess, error: mockToastError },
}));

// mock.module 必须在模块加载前注册，故动态导入被测组件。
const { BackupCodes } = await import("./backup-codes");

const CODES = ["aaaa-1111", "bbbb-2222", "cccc-3333"];

function twoFactorLocalization() {
  return {
    backupCodesDescription: "请妥善保存这些备用代码，每个只能使用一次。",
    backupCodesCopied: "备用代码已复制",
    backupCodesCopyFailed: "复制失败，请手动复制",
    downloadBackupCodes: "下载备用代码",
    printBackupCodes: "打印备用代码",
  };
}

function renderBackupCodes() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(BackupCodes, { codes: CODES }));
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
  return button;
}

beforeEach(() => {
  mockUseAuth.mockReset();
  mockUseAuthPlugin.mockReset();
  mockWriteText.mockReset();
  mockToastSuccess.mockReset();
  mockToastError.mockReset();
  mockDownload.mockReset();
  mockPrint.mockReset();
  mockFormat.mockReset();
  mockFormat.mockReturnValue("FORMATTED");
  mockWriteText.mockResolvedValue(undefined);
  mockUseAuth.mockReturnValue({ localization: { settings: { copyToClipboard: "复制" } } });
  mockUseAuthPlugin.mockReturnValue({ localization: twoFactorLocalization() });
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: mockWriteText },
    configurable: true,
  });
});

describe("BackupCodes", () => {
  it("渲染全部备用代码与说明文案", () => {
    const { container, unmount } = renderBackupCodes();
    expect(container.textContent).toContain("请妥善保存这些备用代码，每个只能使用一次。");
    for (const code of CODES) {
      expect(container.textContent).toContain(code);
    }
    const items = container.querySelectorAll("li");
    expect(items.length).toBe(CODES.length);
    unmount();
  });

  it("复制 → clipboard.writeText(格式化文本) + 复制态反馈", async () => {
    const { container, unmount } = renderBackupCodes();
    await act(async () => {
      clickButton(container, "复制").click();
      await Promise.resolve();
    });
    expect(mockFormat).toHaveBeenCalledTimes(1);
    expect(mockWriteText).toHaveBeenCalledWith("FORMATTED");
    // 官方 useCopyToClipboard 以 aria-label 切换呈现成功反馈（不再重复 toast）
    expect(container.querySelector('button[aria-label="备用代码已复制"]')).not.toBeNull();
    unmount();
  });

  it("剪贴板拒绝 → toast 复制失败", async () => {
    mockWriteText.mockRejectedValue(new Error("denied"));
    const { container, unmount } = renderBackupCodes();
    await act(async () => {
      clickButton(container, "复制").click();
      await Promise.resolve();
    });
    expect(mockToastError).toHaveBeenCalledWith("复制失败，请手动复制");
    expect(mockToastSuccess).not.toHaveBeenCalled();
    unmount();
  });

  it("下载 → downloadTextFile(文本, backup-codes.txt)", () => {
    const { container, unmount } = renderBackupCodes();
    act(() => {
      clickButton(container, "下载备用代码").click();
    });
    expect(mockDownload).toHaveBeenCalledWith("FORMATTED", "backup-codes.txt");
    unmount();
  });

  it("打印 → printTextFile(文本)", () => {
    const { container, unmount } = renderBackupCodes();
    act(() => {
      clickButton(container, "打印备用代码").click();
    });
    expect(mockPrint).toHaveBeenCalledWith("FORMATTED");
    unmount();
  });
});
