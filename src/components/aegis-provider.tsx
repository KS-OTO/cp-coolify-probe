"use client";

/**
 * 腾讯云 RUM（aegis-web-sdk）初始化组件（issue #91 重写）。
 *
 * 接入纪律（项目规则锁定）：
 * - 官方 npm 包 + effect 内动态 import（禁止 CDN script / next/script）
 * - 仅挂载于 `[locale]/layout.tsx` 根布局；实例挂 `globalThis.aegis` 供
 *   error.tsx / global-error.tsx 上报
 *
 * #91 修复项：
 * - **去静默**：初始化失败/配置缺失在开发环境 console.warn（此前 catch {}
 *   全静默，本地初始化失败零信号）
 * - **环境区分**：`NEXT_PUBLIC_TENCENT_RUM_ENV` 白名单校验（枚举见
 *   resolveRumEnv），修复 dev 服务器数据混入 production
 * - **版本标识**：`version` 绑定 version.json（唯一版本源），发布可回溯
 * - **日志类型**：blankScreen 检查、慢接口/页面加载日志、全量接口上报
 *   （api.reportRequest 免控制台白名单）
 * - **uid 时序**：经 src/lib/rum 协调器挂载，登录态晚于 SDK 就绪也不丢
 */
import { useEffect } from "react";

import { attachAegis, resolveRumEnv } from "@/lib/rum";

import appVersion from "../../version.json";

/** RUM 实例挂载点（错误边界 error.tsx / global-error.tsx 经 `globalThis.aegis` 读取上报） */
declare global {
  // eslint-disable-next-line no-var
  var aegis: unknown;
}

/**
 * RUM 初始化组件（渲染 null，副作用仅在客户端执行）。
 *
 * @returns null
 */
export function AegisProvider() {
  useEffect(() => {
    // env 在 effect 内读取：测试可通过调整环境变量后重渲染覆盖两条分支
    const appId = process.env.NEXT_PUBLIC_TENCENT_RUM_APP_ID;
    if (!appId || appId === "unset") {
      if (process.env.NODE_ENV !== "production") {
        console.warn("[rum] NEXT_PUBLIC_TENCENT_RUM_APP_ID 未配置，跳过 RUM 初始化");
      }
      return undefined;
    }
    let cancelled = false;
    void (async () => {
      try {
        const { default: Aegis } = await import("aegis-web-sdk");
        if (cancelled) return;
        const aegis = new Aegis({
          id: appId,
          uin: "",
          reportApiSpeed: true,
          reportAssetSpeed: true,
          spa: true,
          env: resolveRumEnv(
            process.env.NEXT_PUBLIC_TENCENT_RUM_ENV,
            process.env.NODE_ENV ?? "development",
          ),
          version: appVersion.version,
          blankScreen: true,
          slowApiLog: true,
          pageLoadLog: true,
          api: { reportRequest: true },
        });
        globalThis.aegis = aegis;
        attachAegis(aegis);
      } catch (error) {
        // #91：不再全静默——开发环境必须可见（生产不打扰用户）
        if (process.env.NODE_ENV !== "production") {
          console.warn("[rum] aegis 初始化失败", error);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return null;
}
