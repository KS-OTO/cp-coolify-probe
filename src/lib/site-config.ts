/**
 * 站点品牌配置（issue #179）：system_settings → 页面元信息/SEO 单一事实源。
 *
 * 数据库值优先；缺失时由调用方回落 intlayer 字典（标题/描述）与默认图标。
 * `site.url` 仅用于 SEO/OG/canonical/sitemap/robots，不改变认证 baseURL。
 */
import "server-only";
import { SITE_URL } from "@/config/seo";
import { getAllSettings } from "@/data/system-settings";

/** 站点配置存储键（与系统设置表单映射一致） */
export const SITE_SETTING_KEYS = {
  name: "site.name",
  description: "site.description",
  url: "site.url",
  logo: "site.logo",
} as const;

/** 站点品牌配置（全部为非敏感展示字段；空串表示未配置） */
export interface SiteConfig {
  name: string;
  description: string;
  url: string;
  logo: string;
}

/** 空配置（数据库不可用/首次部署时的安全默认） */
export const EMPTY_SITE_CONFIG: SiteConfig = {
  name: "",
  description: "",
  url: "",
  logo: "",
};

/** 环境变量视图（测试可注入） */
export type SiteEnv = Readonly<Record<string, string | undefined>>;

/**
 * 归一化 http(s) URL：trim、去尾斜杠、协议白名单；非法值返回空串。
 *
 * @param raw - 原始 URL（可空）
 * @returns 可安全用于 canonical/OG 的 URL；非法返回空串
 */
export function normalizeSiteUrl(raw: string | null | undefined): string {
  const value = (raw ?? "").trim();
  if (!value) return "";
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    return value.replace(/\/+$/, "");
  } catch {
    return "";
  }
}

/**
 * 键值表 → 站点配置（纯函数，便于单测）。
 *
 * @param record - system_settings 平铺键值
 * @returns 归一化后的站点配置
 */
export function resolveSiteConfig(record: Readonly<Record<string, string>>): SiteConfig {
  return {
    name: (record[SITE_SETTING_KEYS.name] ?? "").trim(),
    description: (record[SITE_SETTING_KEYS.description] ?? "").trim(),
    url: normalizeSiteUrl(record[SITE_SETTING_KEYS.url]),
    logo: (record[SITE_SETTING_KEYS.logo] ?? "").trim(),
  };
}

/**
 * 解析站点基地址：数据库 > `NEXT_PUBLIC_SITE_URL` > `BETTER_AUTH_URL` > 既有默认。
 *
 * @param siteUrl - 数据库站点地址（可空）
 * @param env - 环境变量视图（默认 process.env）
 * @returns 无尾斜杠的绝对基地址
 */
export function resolveSiteBaseUrl(
  siteUrl: string | null | undefined,
  env: SiteEnv = process.env,
): string {
  return (
    normalizeSiteUrl(siteUrl) ||
    normalizeSiteUrl(env.NEXT_PUBLIC_SITE_URL) ||
    normalizeSiteUrl(env.BETTER_AUTH_URL) ||
    normalizeSiteUrl(SITE_URL)
  );
}

/**
 * 读取站点品牌配置；数据库不可用时返回空配置（元信息回落字典，不阻断页面）。
 *
 * @returns 站点配置（永不抛错）
 */
export async function getSiteConfig(): Promise<SiteConfig> {
  try {
    const record = await getAllSettings();
    return resolveSiteConfig(record);
  } catch (error) {
    console.warn("[site-config] 读取失败，回落字典/环境变量", {
      message: error instanceof Error ? error.message : String(error),
    });
    return EMPTY_SITE_CONFIG;
  }
}
