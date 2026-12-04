"use client";

import { usePathname } from "next/navigation";

import { useAuth } from "@better-auth-ui/react";
import {
  Briefcase,
  Code2,
  KeyRound,
  Shield,
  SlidersHorizontal,
  Smartphone,
  User2,
} from "lucide-react";
import { useIntlayer } from "next-intlayer";

import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { jsonObject } from "@/lib/json";

/**
 * 业务定制设置段（官方无对应 `viewPath`，由 `[path]/page.tsx` 白名单直接渲染组件）。
 *
 * @remarks 与 `src/app/[locale]/dashboard/settings/[path]/page.tsx` 的
 * `CUSTOM_SETTINGS_PATHS` 一一对应：本文件负责 Tab 展示，路由负责渲染体，
 * 新增业务段需同步改两处。
 * 官方 `Settings` 是 `"use client"`，服务端路由无法向它注入 JSX children，
 * 故「五段统一 Tab」（A-75）落在路由层：布局渲染本导航，官方 `Settings`
 * 以 `hideNav` 关闭自带 Tab 栏，避免出现两组 Tab / 重复路由。
 */
const BUSINESS_SETTINGS_SEGMENTS = ["preferences", "api-keys", "phone"] as const;

/** 段 → `settings` 字典 Tab 文案 key（intlayer 优先，官方 localization 兜底） */
const TAB_DICT_KEYS: Record<
  string,
  | "tabAccount"
  | "tabSecurity"
  | "tabOrganizations"
  | "tabPreferences"
  | "tabApiKeys"
  | "tabPhone"
  | "tabOauthClients"
> = {
  account: "tabAccount",
  security: "tabSecurity",
  organizations: "tabOrganizations",
  preferences: "tabPreferences",
  "api-keys": "tabApiKeys",
  "oauth-clients": "tabOauthClients",
  phone: "tabPhone",
};

/** 段 → 图标（与官方 `Settings` Tab 栏视觉一致：账户 User2 / 安全 Shield） */
const TAB_ICONS: Record<string, typeof User2> = {
  account: User2,
  security: Shield,
  organizations: Briefcase,
  preferences: SlidersHorizontal,
  "api-keys": KeyRound,
  "oauth-clients": Code2,
  phone: Smartphone,
};

/**
 * 合并官方段 / 插件贡献段 / 业务段，按出现顺序去重。
 *
 * @param officialSegments - `viewPaths.settings` 的值（account / security）
 * @param pluginViews - 各插件 `viewPaths.settings`（organization → organizations）
 * @returns 去重后的 Tab 段列表
 */
function collectSegments(
  officialSegments: readonly string[],
  pluginViews: readonly Record<string, string | undefined>[],
): string[] {
  const pluginSegments = pluginViews.flatMap((views) =>
    Object.values(views).filter((value): value is string => typeof value === "string"),
  );
  return [...new Set([...officialSegments, ...pluginSegments, ...BUSINESS_SETTINGS_SEGMENTS])];
}

/**
 * 由 pathname 推导当前设置段。
 *
 * @remarks 语言前缀不影响判定：只匹配 `basePaths.settings` 之后的首个子段
 * （官方 navigate 会补 locale 前缀，见 AuthDataProvider 的 navigate 实现）。
 *
 * @param pathname - 当前路径（含 locale 前缀）
 * @param settingsBase - 设置组基路径（如 `/dashboard/settings`）
 * @param segments - 合法段列表
 * @param fallback - 未命中子段时的回退段（设置首页重定向到 account）
 * @returns 激活段
 */
function resolveActiveSegment(
  pathname: string,
  settingsBase: string,
  segments: readonly string[],
  fallback: string,
): string {
  const start = pathname.indexOf(`${settingsBase}/`);
  const segment =
    start >= 0 ? (pathname.slice(start + settingsBase.length + 1).split("/")[0] ?? "") : "";
  return segments.includes(segment) ? segment : fallback;
}

/**
 * 设置组统一 Tab 导航（A-75）。
 *
 * 合法段动态推导：官方 `viewPaths.settings`（account / security）
 * + 各插件 `viewPaths.settings`（organization 插件 → organizations）
 * + 业务段（preferences / api-keys）。文案取 intlayer `settings` 字典，
 * 字典缺键时回退官方 `localization.settings`，再回退路由段本身（不硬编码界面语言）。
 * 跳转复用官方 `navigate`（内部按 locale 补前缀），与 `Settings` Tab 的
 * `onClick` 同源。
 *
 * @returns Tab 导航 JSX
 */
export function SettingsTabsNav() {
  const { basePaths, viewPaths, plugins, localization, navigate } = useAuth();
  const pathname = usePathname();
  const content = useIntlayer("settings");

  const segments = collectSegments(
    Object.values(viewPaths.settings),
    plugins.map((plugin) => plugin.viewPaths?.settings ?? {}),
  );
  // 官方 localization.settings 以视图名（account/security）为键：段 → 视图名反查后兜底
  const viewBySegment = new Map(
    Object.entries(viewPaths.settings).map(([view, segment]) => [segment, view]),
  );
  const settingsTexts = jsonObject(localization.settings);

  const labelFor = (segment: string): string => {
    const dictKey = TAB_DICT_KEYS[segment];
    // intlayer 节点不是 string（是带 toString 的 IntlayerNode）——必须 String() 归一，
    // 否则 organizations/preferences/api-keys 永远回落为英文路由段（E2E 实证）
    const dictLabel =
      dictKey && content[dictKey] !== undefined ? String(content[dictKey]).trim() : "";
    if (dictLabel.length > 0) return dictLabel;
    const view = viewBySegment.get(segment);
    const officialText = view ? settingsTexts?.[view] : undefined;
    return typeof officialText === "string" && officialText.length > 0 ? officialText : segment;
  };

  const activeSegment = resolveActiveSegment(
    pathname,
    basePaths.settings,
    segments,
    viewPaths.settings.account,
  );

  return (
    <Tabs value={activeSegment} className="w-full">
      <TabsList aria-label={content.title}>
        {segments.map((segment) => {
          const Icon = TAB_ICONS[segment];
          return (
            <TabsTrigger
              key={segment}
              value={segment}
              className="gap-1"
              onClick={() => navigate({ to: `${basePaths.settings}/${segment}` })}
            >
              {Icon ? <Icon className="text-muted-foreground" aria-hidden="true" /> : null}
              {labelFor(segment)}
            </TabsTrigger>
          );
        })}
      </TabsList>
    </Tabs>
  );
}
