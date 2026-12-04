"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ComponentPropsWithoutRef, PropsWithChildren } from "react";

import type { AdditionalField } from "@better-auth-ui/core";
import { captchaPlugin, type CaptchaRenderProps } from "@better-auth-ui/react/plugins/captcha";
import { useLocale } from "next-intlayer";

import { TurnstileWidget } from "@/components/auth/captcha/turnstile-widget";
import { organizationPlugin } from "@/lib/auth/organization-plugin";
import { ssoPlugin } from "@/lib/auth/sso-plugin";

/** 组织管理页基路径（官方 organization 插件的 basePaths.organization） */
export const ORGANIZATION_BASE_PATH = "/dashboard/organization";

/**
 * 组织 slug 三态（官方 organization 插件契约，W5 提需求 / 契约 4）。
 *
 * - `string`：路由带 `@slug` 段
 * - `undefined`：组织路由但无 slug 段 → session active organization
 * - `null`：非组织路由（个人空间）
 */
export type OrganizationSlug = string | null | undefined;

/** 组织视图段白名单（`organizationPlugin().viewPaths.organization`） */
const ORGANIZATION_VIEW_SEGMENTS: ReadonlySet<string> = new Set([
  ...Object.values(organizationPlugin().viewPaths?.organization ?? {}).filter(
    (value): value is string => typeof value === "string",
  ),
  ...(ssoPlugin().organizationTabs ?? []).map((tab) => tab.path),
]);

/**
 * 从当前路径解析组织 slug（官方三态语义）。
 *
 * @returns 三态 slug
 */
export function useOrganizationSlug(): OrganizationSlug {
  const pathname = usePathname();
  const marker = `${ORGANIZATION_BASE_PATH}/`;
  const index = pathname?.indexOf(marker) ?? -1;
  if (!pathname || index < 0) return null;
  const segment = pathname.slice(index + marker.length).split("/")[0];
  if (!segment) return null;
  const decoded = decodeURIComponent(segment);
  if (decoded.startsWith("@")) {
    const slug = decoded.slice(1);
    return slug.length > 0 ? slug : null;
  }
  return ORGANIZATION_VIEW_SEGMENTS.has(decoded) ? undefined : null;
}

/** `auth-flows` 字典中本文件消费的键 */
export type ProfileCopy = { "profile.bioLabel": string; "profile.bioTooLong": string };

/**
 * UserProfile 个人简介附加字段。
 *
 * @param copy - `auth-flows` 字典内容
 * @returns 官方 additionalFields 配置
 */
export function buildProfileAdditionalFields(copy: ProfileCopy): AdditionalField[] {
  const maxLength = 500;
  return [
    {
      name: "bio",
      type: "string",
      inputType: "textarea",
      label: copy["profile.bioLabel"],
      profile: true,
      signUp: false,
      validate: (value) => {
        if (typeof value === "string" && value.length > maxLength) {
          throw new Error(copy["profile.bioTooLong"].replace("{{max}}", String(maxLength)));
        }
      },
    },
  ];
}

/**
 * 官方组件内部导航链接（intlayer prefix-all 适配）。
 */
export function LocaleLink({
  href,
  to,
  ...props
}: PropsWithChildren<
  { className?: string | undefined; href: string; to?: string | undefined } & Pick<
    ComponentPropsWithoutRef<"a">,
    "aria-disabled" | "tabIndex" | "onClick"
  >
>) {
  const { locale } = useLocale();
  const target = href ?? to;
  const isInternal = target.startsWith("/") && !target.startsWith("//");
  const localized = !isInternal || target.startsWith(`/${locale}`) ? target : `/${locale}${target}`;
  return (
    <Link
      href={localized}
      {...(props.className !== undefined ? { className: props.className } : {})}
      {...(props.onClick ? { onClick: props.onClick } : {})}
      {...(props["aria-disabled"] !== undefined ? { "aria-disabled": props["aria-disabled"] } : {})}
      {...(props.tabIndex !== undefined ? { tabIndex: props.tabIndex } : {})}
    >
      {props.children}
    </Link>
  );
}

/**
 * 可信设备文案（随策略天数变化；0 天时挑战页不渲染信任勾选框）。
 *
 * @param base - 插件自带的两步验证文案
 * @param locale - 当前界面语言
 * @param days - 信任设备天数
 * @returns 合并后的文案对象
 */
export function buildTwoFactorLocalization<T extends Record<string, unknown> | undefined>(
  base: T,
  locale: string,
  days: number,
): T & { trustDeviceDescription: string } {
  const description =
    days > 0
      ? ((
          {
            "zh-CN": `在此设备上 ${days} 天内不再要求两步验证。`,
            "zh-HK": `在此裝置上 ${days} 天內不再要求雙步驗證。`,
            en: `Do not ask for two-factor authentication on this device for ${days} days.`,
          } as Record<string, string>
        )[locale] ?? `Do not ask for two-factor authentication on this device for ${days} days.`)
      : "";
  return { ...base, trustDeviceDescription: description } as T & {
    trustDeviceDescription: string;
  };
}

/**
 * 构建 CAPTCHA 插件（render 引用稳定：内联箭头会重建 Turnstile 并丢失 token）。
 *
 * @param captchaReady - 能力面是否启用 CAPTCHA
 * @param siteKey - Turnstile site key
 * @returns 插件数组（未启用为空）
 */
export function buildCaptchaPlugins(captchaReady: boolean, siteKey: string | null) {
  if (!captchaReady || !siteKey) return [];
  const RenderCaptcha = (props: CaptchaRenderProps) => (
    <TurnstileWidget {...props} siteKey={siteKey} />
  );
  return [captchaPlugin({ render: RenderCaptcha })];
}
