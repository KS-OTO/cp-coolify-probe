"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

import type { CaptchaRenderProps } from "@better-auth-ui/react/plugins/captcha";
import { useIntlayer } from "next-intlayer";

import { useTheme } from "@/components/theme-provider";
import { CAPTCHA_ACTION } from "@/lib/auth/captcha-config";

/** Cloudflare Turnstile 全局对象（显式渲染模式的最小类型） */
interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      callback: (token: string) => void;
      "expired-callback"?: () => void;
      "error-callback"?: (errorCode?: string) => void;
      theme?: "auto" | "light" | "dark";
      /** 挑战用途标记；服务端 `expectedAction` 必须与之相同（审计 F7） */
      action?: string;
      size?: "normal" | "compact" | "flexible";
    },
  ) => string;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_ID = "cf-turnstile-script";
const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

/** 字典消费形状（`auth-flows` 自增键） */
interface CaptchaCopy {
  "captcha.loadFailed": string;
  "captcha.retry": string;
}

/** 加载 Turnstile 脚本（单例；已加载时立即 resolve） */
function loadTurnstileScript(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.turnstile) return Promise.resolve();
  const existing = document.getElementById(SCRIPT_ID) as HTMLScriptElement | null;
  if (existing) {
    return new Promise((resolve, reject) => {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("turnstile load failed")), {
        once: true,
      });
    });
  }
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.id = SCRIPT_ID;
    script.src = SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.addEventListener("load", () => resolve(), { once: true });
    script.addEventListener("error", () => reject(new Error("turnstile load failed")), {
      once: true,
    });
    document.head.appendChild(script);
  });
}

/** 控件状态：loading=脚本/挑战框未就绪，ready=可交互，failed=加载失败可重试 */
type WidgetStatus = "loading" | "ready" | "failed";

/** 控件挂载参数（把 effect 内的分支收敛到独立函数，控制 hook 复杂度） */
interface MountTurnstileOptions {
  container: HTMLDivElement;
  siteKey: string;
  theme: "auto" | "light" | "dark";
  widgetIdRef: { current: string | null };
  failedRef: { current: boolean };
  setToken: (token: string) => void;
  clearToken: () => void;
  setReset: (reset: (() => void) | null) => void;
  setErrorCode: (code: string | null) => void;
  setStatus: (status: WidgetStatus) => void;
  isCancelled: () => boolean;
}

/**
 * 脚本就绪后显式渲染控件并接线回调（effect 主体）。
 *
 * @param options - 容器、回调与状态写入器
 */
async function mountTurnstile(options: MountTurnstileOptions): Promise<void> {
  const { container, siteKey, theme, widgetIdRef, failedRef, setToken, clearToken } = options;
  const { setReset, setErrorCode, setStatus, isCancelled } = options;
  try {
    await loadTurnstileScript();
    if (isCancelled()) return;
    if (!window.turnstile) {
      // 脚本加载完成却没有全局 API（广告拦截器/企业代理替换脚本内容）：
      // 必须显式失败，否则界面永远停在空白加载态（审计 F3）
      clearToken();
      setErrorCode("api_missing");
      setStatus("failed");
      return;
    }
    widgetIdRef.current = window.turnstile.render(container, {
      sitekey: siteKey,
      theme,
      action: CAPTCHA_ACTION,
      callback: (token) => setToken(token),
      "expired-callback": () => clearToken(),
      "error-callback": (code) => {
        // 挑战帧不可达（VPN/代理/域名未登记）时官方控件只留一句报错，
        // 用户无从重试；收敛成统一失败态，重试按钮会重建控件。
        failedRef.current = true;
        clearToken();
        setErrorCode(code ?? null);
        setStatus("failed");
      },
    });
    if (!failedRef.current) setStatus("ready");
    setReset(() => {
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.reset(widgetIdRef.current);
      }
    });
  } catch {
    // 脚本不可达（CSP/拦截/离线）：服务端 fail-closed，界面必须说明原因
    if (isCancelled()) return;
    clearToken();
    setStatus("failed");
  }
}

/** 控件控制器对外接口 */
interface TurnstileController {
  /** 挑战容器 */
  containerRef: RefObject<HTMLDivElement | null>;
  /** 当前状态 */
  status: WidgetStatus;
  /** 官方控件错误码（失败态展示） */
  errorCode: string | null;
  /** 重建控件（失败态重试） */
  retry: () => void;
}

/**
 * Turnstile 控件生命周期：懒加载脚本 → 显式渲染 → 重置/卸载。
 *
 * 主题只在首次渲染取值：把 `resolvedMode` 放进 effect 依赖会让切主题重建控件、
 * 清掉已解出的 token（与审计 F2 同一类问题）。ref 仅在 effect 内写入。
 *
 * @param props - 官方 render props（setToken/clearToken/setReset）+ siteKey
 * @returns 容器 ref、状态、错误码与重试函数
 */
function useTurnstileWidget({
  siteKey,
  setToken,
  clearToken,
  setReset,
}: CaptchaRenderProps & { siteKey: string }): TurnstileController {
  const { resolvedMode } = useTheme();
  const themeRef = useRef(resolvedMode);
  useEffect(() => {
    themeRef.current = resolvedMode;
  }, [resolvedMode]);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  /** 挑战帧是否已报错；同步 render 期间触发 error-callback 时用于抑制 ready 覆盖。 */
  const failedRef = useRef(false);
  const [status, setStatus] = useState<WidgetStatus>("loading");
  const [attempt, setAttempt] = useState(0);
  /**
   * 官方控件的错误码（如 `110200` = 站点键未授权当前域名）。
   *
   * 失败提示里带出错误码，运维无需开控制台即可区分「域名未登记」与
   * 「网络被拦」，这两类问题分别落在 Cloudflare 控制台与客户端网络。
   */
  const [errorCode, setErrorCode] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    failedRef.current = false;
    setErrorCode(null);
    const container = containerRef.current;
    if (container) {
      void mountTurnstile({
        container,
        siteKey,
        theme: themeRef.current,
        widgetIdRef,
        failedRef,
        setToken,
        clearToken,
        setReset,
        setErrorCode,
        setStatus,
        isCancelled: () => cancelled,
      });
    }

    return () => {
      cancelled = true;
      setReset(null);
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
  }, [siteKey, attempt, setToken, clearToken, setReset]);

  const retry = useCallback(() => {
    setStatus("loading");
    setAttempt((value) => value + 1);
  }, []);

  return { containerRef, status, errorCode, retry };
}

/**
 * Cloudflare Turnstile 渲染器（接入官方 `captchaPlugin({ render })`）。
 *
 * - token 单次使用：表单失败后由官方 `registerReset` 触发 `reset()`；
 * - 过期/出错 → 清空 token，用户可重新验证；
 * - 脚本懒加载，仅当页面出现 captcha 时请求；
 * - **加载失败必须可见**：脚本被 CSP/广告拦截/代理拦下时，容器会保持空白，
 *   用户只会收到服务端 `Missing CAPTCHA response`——因此失败态渲染
 *   `role="alert"` 提示与重试按钮（issue #161 后续同类问题的现场证据）。
 *
 * @param props - 官方 render props（setToken/clearToken/setReset）+ siteKey
 * @param props.siteKey - Turnstile site key（服务端能力面下发）
 */
export function TurnstileWidget(props: CaptchaRenderProps & { siteKey: string }) {
  const copy = useIntlayer("auth-flows") as unknown as CaptchaCopy;
  const { containerRef, status, errorCode, retry } = useTurnstileWidget(props);

  return (
    <div className="space-y-2">
      <div
        ref={containerRef}
        data-slot="turnstile-widget"
        data-state={status}
        className="min-h-[65px]"
        hidden={status === "failed"}
      />
      {status === "failed" ? (
        <div role="alert" className="text-muted-foreground space-y-1 text-xs">
          <p>
            {copy["captcha.loadFailed"]}
            {errorCode ? <span className="font-mono"> ({errorCode})</span> : null}
          </p>
          <button
            type="button"
            className="text-foreground font-medium underline underline-offset-4"
            onClick={retry}
          >
            {copy["captcha.retry"]}
          </button>
        </div>
      ) : null}
    </div>
  );
}
