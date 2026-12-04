/**
 * better-auth 模型 → drizzle 表映射（运行时与官方 CLI 共用单一事实源）。
 *
 * @remarks
 * - 键名必须与 better-auth 内部模型名一致（对模型名做小写归一，如 `apikey`）；
 * - 插件新增模型（device-authorization / passkey / sso / oauth-provider / jwt）
 *   必须在此注册，否则插件 DB 操作抛「model not found」；
 * - `drizzle.config.ts` 的 schema 由 `src/db/schema` 聚合导入，本映射只服务
 *   adapter 查找，不参与迁移生成。
 */
import * as schema from "@/db/schema";

export const authAdapterSchema = {
  user: schema.users,
  account: schema.accounts,
  session: schema.sessions,
  verification: schema.verifications,
  organization: schema.organizationTable,
  member: schema.memberTable,
  invitation: schema.invitationTable,
  twoFactor: schema.twoFactor,
  // #148：api-key 插件模型（键名小写，better-auth 查找时归一）
  apikey: schema.apikey,
  // 官方 device-authorization 插件（驼峰模型名）
  deviceCode: schema.deviceCode,
  passkey: schema.passkeyTable,
  team: schema.teamTable,
  teamMember: schema.teamMemberTable,
  organizationRole: schema.organizationRoleTable,
  ssoProvider: schema.ssoProvider,
  // OAuth 2.1 / OIDC Provider 模型（@better-auth/oauth-provider 1.7.18）
  oauthClient: schema.oauthClient,
  oauthResource: schema.oauthResource,
  oauthClientResource: schema.oauthClientResource,
  oauthRefreshToken: schema.oauthRefreshToken,
  oauthAccessToken: schema.oauthAccessToken,
  oauthConsent: schema.oauthConsent,
  oauthClientAssertion: schema.oauthClientAssertion,
  // JWT 插件（ID Token / JWT 访问令牌签名密钥）
  jwks: schema.jwks,
};
