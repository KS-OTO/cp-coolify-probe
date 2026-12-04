/**
 * Schema 聚合入口
 *
 * - 统一导出所有业务表 / 枚举 / 关系 / 推导类型
 * - 供 `drizzle.config.ts` 与 `src/db/index.ts` 引用
 * - 业务代码按需 import 具体子模块（避免循环依赖）
 */
export * from "@/db/schema/users";
export * from "@/db/schema/roles";
export * from "@/db/schema/organizations";
export * from "@/db/schema/audit-logs";
export * from "@/db/schema/oauth-providers";
export * from "@/db/schema/oauth-provider-roles";
export * from "@/db/schema/oauth-login-attempts";
export * from "@/db/schema/organization-plugin";
export * from "@/db/schema/two-factor";
export * from "@/db/schema/api-keys";
export * from "@/db/schema/api-key";
export * from "@/db/schema/notifications";
export * from "@/db/schema/system-settings";
export * from "@/db/schema/storage-backends";
export * from "@/db/schema/email";
export * from "@/db/schema/sms-providers";
export * from "@/db/schema/device-code";
// 内部层 schema re-export（导出面经占位替换移除该行，见治理方案 §4.5.4）
export * from "@/db/schema/internal/rule-files";
export * from "@/db/schema/passkey";
export * from "@/db/schema/organization-access";
export * from "@/db/schema/sso";
export * from "@/db/schema/username";
export * from "@/db/schema/oauth-provider";
export * from "@/db/schema/jwks";
// APP 业务域（v2.0：用户投影 / 设备台账 / 设备会话 / 关联历史 / 运行时开关）
export * from "@/db/schema/user-admin-index";
export * from "@/db/schema/identity-revocations";
export * from "@/db/schema/app-account-legacy-ids";
export * from "@/db/schema/billing";
export * from "@/db/schema/devices";
export * from "@/db/schema/feature-flags";
export * from "@/db/schema/consent";
export * from "@/db/schema/idempotency";
export * from "@/db/schema/policies";
export * from "@/db/schema/entries";
export * from "@/db/schema/diagnostic-bundles";
export * from "@/db/schema/network-policies";
export * from "@/db/schema/policy-apply";
export * from "@/db/schema/stats";
export * from "@/db/schema/stats-purge";
export * from "@/db/schema/app-notifications";
export * from "@/db/schema/app-feedback";
// 内容运营域（placements / banners / announcements，v2.0）
export * from "@/db/schema/content";
