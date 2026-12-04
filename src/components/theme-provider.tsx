/**
 * 主题 Provider（暗色/亮色模式，自研实现，替代 next-themes）
 *
 * v2.1.1 dev 审计修复（FS-4/UI-1）：next-themes 0.4.6 在 React 客户端树内渲染
 * 主题初始化 <script>，触发 React 19.2 "Encountered a script tag" 告警；
 * 自研 Provider 将 FOUC 脚本移入根布局 <head>（服务端渲染进 HTML，浏览器
 * 先行执行，不经客户端 React 树），客户端仅做状态管理，零告警。
 *
 * - `.dark` 类驱动 shadcn CSS 变量双色板（globals.css）
 * - 保持既有 API（preference / resolvedMode / setPreference / useTheme），
 *   调用方无需改动
 * - SSR 与客户端首帧渲染一致（resolvedMode 保守回退 "light"），
 *   杜绝 hydration mismatch；真实主题在挂载后读取 localStorage + 系统偏好
 *
 * 使用方式：
 * <ThemeProvider>
 *   {children}
 * </ThemeProvider>
 *
 * FOUC 脚本（防主题闪烁）由根布局在 <head> 中渲染，见 src/app/[locale]/layout.tsx。
 */
"use client";

import type { ReactNode } from "react";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

/** 主题偏好（含 system） */
export type ThemePreference = "light" | "dark" | "system";

/** 解析后的实际主题模式 */
export type ResolvedThemeMode = "light" | "dark";

/** ThemeProvider Context 值 */
export interface ThemeContextValue {
  preference: ThemePreference;
  resolvedMode: ResolvedThemeMode;
  setPreference: (next: ThemePreference) => void;
}

/** localStorage 存储键（与 FOUC 脚本约定一致） */
const STORAGE_KEY = "theme";

/** 系统暗色查询 */
const DARK_QUERY = "(prefers-color-scheme: dark)";

const ThemeContext = createContext<ThemeContextValue | null>(null);

export interface ThemeProviderProps {
  children: ReactNode;
  defaultPreference?: ThemePreference;
}

/** 从 localStorage 读取偏好（无效值/不可用回退 null） */
function getStoredPreference(): ThemePreference | null {
  if (typeof window === "undefined") return null;
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    if (value === "light" || value === "dark" || value === "system") return value;
  } catch {
    // localStorage 不可用（隐私模式等）时回退默认
  }
  return null;
}

/** 读取系统暗色模式（仅客户端可读，SSR 回退 light 保持一致性） */
function getSystemMode(): ResolvedThemeMode {
  if (typeof window === "undefined") return "light";
  return window.matchMedia(DARK_QUERY).matches ? "dark" : "light";
}

/**
 * 主题 Provider 组件（自研实现）
 *
 * @param props - 组件属性
 * @param props.children - 子节点
 * @param props.defaultPreference - 默认主题偏好（light/dark/system）
 * @returns 渲染的 Provider 树
 */
export function ThemeProvider({ children, defaultPreference = "system" }: ThemeProviderProps) {
  // SSR 与客户端首帧一致：preference 初值 = defaultPreference，systemMode 初值 = "light"
  const [preference, setPreference] = useState<ThemePreference>(defaultPreference);
  const [systemMode, setSystemMode] = useState<ResolvedThemeMode>("light");

  // 挂载后：读取存储偏好 + 系统偏好，并监听系统主题变化
  // 说明：此处为「外部系统（localStorage/matchMedia）同步」——规则认可的 effect 合法用途；
  // 不能用渲染期派生替代（SSR 首帧必须与 store 无关，防 hydration mismatch）
  useEffect(() => {
    const stored = getStoredPreference();
    // 外部系统同步（localStorage）——effect 合法用途
    // oxlint-disable-next-line
    if (stored) setPreference(stored);
    const updateSystemMode = () => setSystemMode(getSystemMode());
    // 外部系统同步（matchMedia 初始值）——effect 合法用途
    // oxlint-disable-next-line
    updateSystemMode();
    const mq = window.matchMedia(DARK_QUERY);
    mq.addEventListener("change", updateSystemMode);
    return () => mq.removeEventListener("change", updateSystemMode);
  }, []);

  const resolvedMode: ResolvedThemeMode = preference === "system" ? systemMode : preference;

  // 应用主题 class（FOUC 脚本已先行应用；此处同步 state 驱动的变更）
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", resolvedMode === "dark");
    root.style.colorScheme = resolvedMode;
  }, [resolvedMode]);

  const updatePreference = useCallback((next: ThemePreference) => {
    setPreference(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // 存储不可用不影响本次切换
    }
  }, []);

  const contextValue = useMemo<ThemeContextValue>(
    () => ({ preference, resolvedMode, setPreference: updatePreference }),
    [preference, resolvedMode, updatePreference],
  );

  return <ThemeContext.Provider value={contextValue}>{children}</ThemeContext.Provider>;
}

/**
 * 读取 Theme Context
 *
 * @returns ThemeContextValue
 * @throws 未在 ThemeProvider 内使用时抛出
 */
export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useTheme 必须在 <ThemeProvider> 内使用");
  }
  return ctx;
}
