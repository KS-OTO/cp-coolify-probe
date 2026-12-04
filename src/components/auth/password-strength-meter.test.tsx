/// <reference lib="dom" />

/**
 * PasswordStrengthMeter 测试。
 *
 * - emailAndPassword.strengthMeter 关闭时完全不渲染
 * - 空密码不渲染
 * - weak/fair/good/strong 文案与分段填充数量
 * - 受控更新：re-render 新密码后文字与填充随之变化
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

const mockUseAuth = mock(() => ({}));

mock.module("@better-auth-ui/react", () => ({
  // 展开真实模块后再覆盖：工厂只列部分导出会让其余命名导入在 ESM 下解析失败
  ...realAuthUi,
  useAuth: mockUseAuth,
}));

const { PasswordStrengthMeter } = await import("./password-strength-meter");

function authConfig(overrides: { strengthMeter?: boolean; minPasswordLength?: number } = {}) {
  return {
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      ...overrides,
    },
    localization: {
      auth: {
        passwordStrength: "密码强度",
        passwordWeak: "弱",
        passwordFair: "一般",
        passwordGood: "良好",
        passwordStrong: "强",
      },
    },
  };
}

function renderMeter(password: string) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const render = (nextPassword: string) => {
    act(() => {
      root.render(React.createElement(PasswordStrengthMeter, { password: nextPassword }));
    });
  };
  render(password);
  return {
    container,
    rerender: render,
    unmount: () => {
      act(() => {
        root.unmount();
      });
      document.body.removeChild(container);
    },
  };
}

/** 装饰条填充数量（每段仅在达到分数时叠加颜色类） */
function filledSegments(container: HTMLElement) {
  const bar = container.querySelector('[aria-hidden="true"]');
  if (!bar) return 0;
  return Array.from(bar.children).filter((node) =>
    /bg-(destructive|amber-500|sky-500|emerald-500)/.test(node.className),
  ).length;
}

beforeEach(() => {
  mockUseAuth.mockReset();
  mockUseAuth.mockReturnValue(authConfig({ strengthMeter: true }));
});

describe("PasswordStrengthMeter", () => {
  it("strengthMeter 关闭 → 不渲染任何内容", () => {
    mockUseAuth.mockReturnValue(authConfig({ strengthMeter: false }));
    const { container, unmount } = renderMeter("abcdefgh1!");
    expect(container.innerHTML).toBe("");
    unmount();
  });

  it("空密码 → 不渲染任何内容", () => {
    const { container, unmount } = renderMeter("");
    expect(container.innerHTML).toBe("");
    unmount();
  });

  it("弱密码 → 标签「弱」且仅填充 1 段", () => {
    const { container, unmount } = renderMeter("abcdefgh1!");
    expect(container.textContent).toContain("密码强度");
    expect(container.textContent).toContain("弱");
    expect(filledSegments(container)).toBe(1);
    unmount();
  });

  it("一般密码 → 标签「一般」且填充 2 段", () => {
    const { container, unmount } = renderMeter("Abcdefgh1!");
    expect(container.textContent).toContain("一般");
    expect(filledSegments(container)).toBe(2);
    unmount();
  });

  it("良好密码 → 标签「良好」且填充 3 段", () => {
    const { container, unmount } = renderMeter("Abcdefgh1!xyzQ");
    expect(container.textContent).toContain("良好");
    expect(filledSegments(container)).toBe(3);
    unmount();
  });

  it("强密码 → 标签「强」且填充 4 段", () => {
    const { container, unmount } = renderMeter("aB3$dE6&gH9!");
    expect(container.textContent).toContain("强");
    expect(filledSegments(container)).toBe(4);
    unmount();
  });

  it("aria-live 区域播报密码强度文案", () => {
    const { container, unmount } = renderMeter("aB3$dE6&gH9!");
    const live = container.querySelector('[aria-live="polite"]');
    expect(live?.textContent).toContain("密码强度: 强");
    unmount();
  });

  it("密码更新 → 文案与填充同步变化", () => {
    const { container, rerender, unmount } = renderMeter("abcdefgh1!");
    expect(filledSegments(container)).toBe(1);
    rerender("aB3$dE6&gH9!");
    expect(container.textContent).toContain("强");
    expect(filledSegments(container)).toBe(4);
    unmount();
  });
});
