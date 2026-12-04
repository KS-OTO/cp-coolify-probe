"use client";

import { useEffect } from "react";

import { jsonObject } from "@/lib/json";

/** 自包含样式（常量，避免组件函数超长；语义变量映射 light/dark） */ const GLOBAL_ERROR_STYLES = `
  :root {
    color-scheme: light;
    --bg: 246 248 250;
    --card: 255 255 255;
    --fg: 24 24 27;
    --muted: 113 113 122;
    --primary: 21 128 61;
    --primary-fg: 250 250 250;
    --ring: 21 128 61;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      color-scheme: dark;
      --bg: 9 9 11;
      --card: 24 24 27;
      --fg: 250 250 250;
      --muted: 161 161 170;
      --primary: 34 197 94;
      --primary-fg: 9 9 11;
      --ring: 34 197 94;
    }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    min-height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px 16px;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', sans-serif;
    background: rgb(var(--bg));
    color: rgb(var(--fg));
  }
  /* 背景装饰（与 Tailwind 错误页族同构图的自包含实现）：品牌圆斑 + 网格 */
  body::before {
    content: '';
    position: fixed;
    inset: 0;
    pointer-events: none;
    background: radial-gradient(56% 42% at 50% 32%, rgb(var(--primary) / 0.08), transparent 70%);
  }
  body::after {
    content: '';
    position: fixed;
    inset: 0;
    pointer-events: none;
    background-image:
      linear-gradient(to right, rgb(var(--muted) / 0.12) 1px, transparent 1px),
      linear-gradient(to bottom, rgb(var(--muted) / 0.12) 1px, transparent 1px);
    background-size: 3rem 3rem;
    -webkit-mask-image: radial-gradient(ellipse 60% 50% at 50% 40%, black 20%, transparent 70%);
    mask-image: radial-gradient(ellipse 60% 50% at 50% 40%, black 20%, transparent 70%);
  }
  .ge-card {
    position: relative;
    z-index: 1;
    width: 100%;
    max-width: 480px;
    padding: 40px 32px;
    text-align: center;
    background: rgb(var(--card));
    border: 1px solid rgb(var(--muted) / 0.2);
    border-radius: 1rem;
    box-shadow:
      0 1px 2px rgb(0 0 0 / 0.04),
      0 12px 32px rgb(0 0 0 / 0.06);
    animation: ge-enter 280ms cubic-bezier(0.16, 1, 0.3, 1) both;
  }
  /* 超大渐变状态码（装饰性，与错误页族 .error-* 同视觉语言） */
  .ge-code {
    margin: 0;
    font-size: clamp(4.5rem, 18vw, 7rem);
    font-weight: 900;
    line-height: 1;
    letter-spacing: -0.05em;
    background: linear-gradient(to bottom, rgb(var(--fg) / 0.6), rgb(var(--fg) / 0.1));
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
    user-select: none;
  }
  .ge-card h1 {
    margin: 8px 0 0;
    font-size: 24px;
    letter-spacing: -0.02em;
  }
  .ge-card p {
    max-width: 36ch;
    margin: 12px auto 0;
    color: rgb(var(--muted));
    line-height: 1.6;
  }
  .ge-retry {
    margin-top: 24px;
    padding: 9px 28px;
    font-size: 14px;
    font-weight: 500;
    color: rgb(var(--primary-fg));
    background: rgb(var(--primary));
    border: none;
    border-radius: 0.5rem;
    cursor: pointer;
    transition: filter 150ms ease, transform 150ms ease;
  }
  .ge-retry:hover { filter: brightness(1.08); }
  .ge-retry:active { transform: translateY(1px); }
  .ge-retry:focus-visible {
    outline: 3px solid rgb(var(--ring) / 0.5);
    outline-offset: 2px;
  }
  .ge-card .ge-digest {
    margin: 16px 0 0;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 12px;
    color: rgb(var(--muted));
    opacity: 0.7;
  }
  @keyframes ge-enter {
    from { opacity: 0; transform: translateY(8px); }
    to { opacity: 1; transform: none; }
  }
  @media (prefers-reduced-motion: reduce) {
    * { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; }
  }
`;

/**
 * 前端审查 P3：按 documentElement.lang（[locale]/layout 设置）三档映射文案
 * ——global-error 无 Provider 链，无法用 intlayer。
 *
 * @returns 兜底文案（lang 标记 + 标题/正文/按钮/事件编号前缀）
 */
function resolveErrorCopy() {
  const lang = typeof document !== "undefined" ? document.documentElement.lang : "";
  if (lang.startsWith("zh-HK")) {
    return {
      lang: "zh-HK",
      title: "應用出現嚴重錯誤",
      body: "頁面載入失敗，請重新整理重試。如果問題持續出現，請聯絡支援團隊。",
      retry: "重新載入",
      digest: "事件編號：",
    };
  }
  if (lang.startsWith("zh")) {
    return {
      lang: "zh-CN",
      title: "应用出现严重错误",
      body: "页面加载失败，请刷新重试。如果问题持续出现，请联系支持团队。",
      retry: "重新加载",
      digest: "事件编号：",
    };
  }
  return {
    lang: "en",
    title: "Something went wrong",
    body: "The page failed to load. Please refresh and try again, or contact support if the issue persists.",
    retry: "Reload",
    digest: "Event ID: ",
  };
}

/**
 * 全局兜底错误边界（自含 `<html><body>`）。
 *
 * 与 `error.tsx` 的区别：
 * - `error.tsx` 处理的是**路由段内部**抛出的错误
 * - `global-error.tsx` 处理的是 **Root Layout 自身**抛出的错误（此时连 `<html>` 都没渲染）
 * - 因此本组件必须**自包含** `<html>` 与 `<body>`，不依赖任何组件库
 *
 * 安全（2026-08 体验/安全审查）：
 * - **不向用户展示 `error.message`**（生产错误可能含 DB/路径/服务名等实现细节），
 *   只显示固定安全文案与事件编号（digest）；完整 message 仅上报监控/console
 * - 视觉：复刻语义变量的自包含最小样式（2026-08 错误页族统一：渐变状态码、
 *   品牌圆斑 + 网格背景、卡片阴影、入场动效），`prefers-color-scheme` 暗色适配，
 *   按钮 hover/active/focus-visible 态，`prefers-reduced-motion` 尊重
 *
 * @param error - Next.js 注入的 Error 实例（仅上报，不展示）
 * @param reset - Next.js 提供的重试函数
 * @returns 自含 html 的兜底页 JSX
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    try {
      const aegis = jsonObject(globalThis.aegis);
      const reporter = aegis?.error;
      if (typeof reporter === "function") Reflect.apply(reporter, aegis, [error]);
    } catch {
      // 上报失败静默
    }
    // eslint-disable-next-line no-console
    console.error("[GlobalError]", error);
  }, [error]);

  const copy = resolveErrorCopy();

  return (
    <html lang={copy.lang} suppressHydrationWarning>
      <head>
        <style>{GLOBAL_ERROR_STYLES}</style>
      </head>
      <body>
        <div className="ge-card">
          {/* 超大渐变状态码（装饰性，与 Tailwind 错误页族同视觉语言） */}
          <p className="ge-code" aria-hidden="true">
            500
          </p>
          <h1>{copy.title}</h1>
          <p>{copy.body}</p>
          <button type="button" className="ge-retry" onClick={reset}>
            {copy.retry}
          </button>
          {error.digest ? (
            <p className="ge-digest">
              {copy.digest}
              {error.digest}
            </p>
          ) : null}
        </div>
      </body>
    </html>
  );
}
