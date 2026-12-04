/**
 * OAuth 提供方的 better-auth-ui 显示配置映射。
 *
 * `AuthSocialProvider` 支持两种形态：内建 provider 的字符串 id（官方据此取
 * 品牌名与图标），或 `{ id, label }` 自定义展示。DB 中 `providerId` 与 `name`
 * 分离（如 `wecom` → “企业微信”）：直接把 providerId 当字符串传入会丢失
 * DB 显示名，UI 只剩首字母大写的 id（`Wecom`）。
 *
 * 规则：显示名与「id 首字母大写」相同（内建品牌）→ 传字符串保留官方图标；
 * 否则传自定义对象使用 DB 名称。图标列（lucide 名）暂不映射——官方
 * `CustomSocialProvider.icon` 需要 React 节点，跨 RSC 边界传递成本高于收益。
 */

/** 与 `@better-auth-ui/core` 的 `AuthSocialProvider` 结构兼容（避免值导入 UI 包） */
export type SocialProviderDisplay = string | { id: string; label: string };

/** DB 提供方行（仅需要的两列） */
export interface OAuthProviderDisplaySource {
  providerId: string;
  name: string;
}

/** 将 DB 行映射为 better-auth-ui 的 `socialProviders` 配置项 */
export function toSocialProviderDisplay(
  provider: OAuthProviderDisplaySource,
): SocialProviderDisplay {
  const id = provider.providerId;
  const label = provider.name?.trim() ?? "";
  // 品牌大小写差异（GitHub vs github）仍视为内建 id：大小写不敏感比较
  const sameBrand = label.toLowerCase() === id.toLowerCase();
  return label && !sameBrand ? { id, label } : id;
}
