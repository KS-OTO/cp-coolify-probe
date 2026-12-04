/**
 * 官方 `@better-auth/sso` 服务端插件选项（服务端 `plugins.ts` 唯一来源）。
 *
 * 组织级 SSO 的装配面（与 UI 侧 `ssoPlugin` 一一对应）：
 * - `domainVerification.enabled`：provider 注册后必须通过 DNS TXT 校验域名，
 *   未验证的 provider 不参与「邮箱 → provider」发现；UI 的组织页签提供
 *   `SsoDomainVerification` 发/验 token 的完整闭环；
 * - `organizationProvisioning`：通过组织 provider 登录（或已验证域名命中唯一
 *   组织）的用户自动成为该组织 `member`——这是组织 SSO 的核心收益，显式声明
 *   避免依赖官方隐式默认值；
 * - `saml`：SAML 侧安全硬化（拒绝未关联 AuthnRequest 的响应、要求时间戳、
 *   拒绝 SHA-1/RSA1_5 等已弃用算法）。官方默认 `requireTimestamps:false` /
 *   `onDeprecated:"warn"`，本项目按「严格实现」收紧；若内部 IdP 不发送
 *   NotBefore/NotOnOrAfter，可在此单独放宽该 provider 兼容性（全局面）。
 *
 * @remarks
 * - 1.7.18 的 `SSOOptions` **没有** `organization` / `emailFirst` 选项——那两个
 *   是 UI 插件（`@better-auth-ui/core/plugins/sso`）的概念，服务端只需注册
 *   `sso()`；组织隔离由 provider 行的 `organizationId` 与组织插件共同实现。
 * - 插件模型名保持官方默认 `ssoProvider`，必须与 drizzle adapter schema map
 *   的键（`src/lib/auth/config.ts` 的 `authAdapterSchema.ssoProvider`）一致。
 * - 注册端点 `/sso/register` 对任何已登录用户开放（官方默认，`providersLimit`
 *   每用户 10 个）。本项目 UI 只暴露组织维度入口；若需禁止个人 provider，
 *   应在路由/网关层拦截该端点，而不是把 provider 限额设为 0（会一并禁掉
 *   组织管理员的自助注册）。
 */
import type { BetterAuthOptions } from "better-auth";

import { type SSOOptions, sso } from "@better-auth/sso";

/** DNS TXT 校验记录前缀（插件自动前置 `_`，即 `_better-auth-token-<providerId>`） */
export const SSO_DOMAIN_VERIFICATION_TOKEN_PREFIX = "better-auth-token";

/** 组织成员自动开通时的默认角色（组织插件内置角色目录） */
export const SSO_ORGANIZATION_PROVISIONING_ROLE = "member";

/**
 * 构建 SSO 服务端插件选项。
 *
 * @returns 官方 `sso()` 可直接消费的选项
 */
export function buildSsoOptions(): SSOOptions {
  return {
    // 组织级 SSO：通过组织 provider 登录的用户自动入组（官方默认即启用，
    // 此处显式声明默认角色，避免与组织角色目录漂移时静默落错角色）。
    organizationProvisioning: {
      defaultRole: SSO_ORGANIZATION_PROVISIONING_ROLE,
    },
    domainVerification: {
      enabled: true,
      tokenPrefix: SSO_DOMAIN_VERIFICATION_TOKEN_PREFIX,
    },
    saml: {
      // 仅接受与已发起 AuthnRequest 关联的响应（防重放 / 跨 provider 注入）
      enableInResponseToValidation: true,
      // IdP 发起的未请求响应是已知攻击面（SAML2Int 不建议）
      allowIdpInitiated: false,
      // 企业 IdP（Okta / Entra ID / OneLogin）均按 SAML2Int 发送时间戳
      requireTimestamps: true,
      // SHA-1 / RSA1_5 / 3DES 一律拒绝，而非仅告警
      algorithms: { onDeprecated: "reject" },
    },
    // trustEmailVerified 保持官方默认 false（官方已标记 deprecated；信任链
    // 交给 domainVerification + accountLinking.trustedProviders）
  };
}

/**
 * 构建 SSO 服务端插件实例数组。
 *
 * @returns 单元素插件数组（组织插件之后注册，`organization` 模型需已存在）
 */
export function buildSsoPlugins(): NonNullable<BetterAuthOptions["plugins"]> {
  return [sso(buildSsoOptions())];
}
