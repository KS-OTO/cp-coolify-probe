import type { BetterAuthOptions } from "better-auth";

/**
 * 用户附加字段（role/bio/timezone/locale + v2.2.5 OAuth 快照/载荷，契约 §5.2 对齐）。
 *
 * 自 config.ts 拆分（W4 max-lines 收口）：纯静态声明，无外部依赖。
 *
 * @returns better-auth user.additionalFields 配置
 */
export function buildAdditionalFields(): NonNullable<
  NonNullable<BetterAuthOptions["user"]>["additionalFields"]
> {
  return {
    role: {
      type: "string",
      required: false,
      defaultValue: "normal-user",
      input: false,
    } as const,
    bio: {
      type: "string",
      required: false,
    } as const,
    timezone: {
      type: "string",
      required: false,
      defaultValue: "Asia/Shanghai",
    } as const,
    locale: {
      type: "string",
      required: false,
      defaultValue: "zh-CN",
    } as const,
    // v2.2.5：OAuth 快照（input:false——仅服务端钩子注入）
    externalRole: { type: "string", required: false, input: false } as const,
    externalRoleProvider: { type: "string", required: false, input: false } as const,
    // 签名角色载荷：**必须 input:true**。better-auth 1.7.14 的
    // `parseAdditionalUserInputFromProviderProfile` 会在进入 databaseHooks 前丢弃
    // 全部 input:false 字段（防 IdP 注入 role/banned），input:false 会让
    // oauthUserCreateBefore 永远看不到载荷 → 新用户准入判定/角色映射整体失效。
    // 安全由验签钩子保证：user.create.before / user.update.before 对无法验签的值
    // 一律删除（见 oauth-hooks.ts），伪造写入不会落库。
    oauthRoles: { type: "string", required: false, input: true } as const,
    // A-37：首登强制改密标记。仅服务端可写（users-admin 置位、自助改密钩子清除，
    // input:false 阻断客户端伪造）；returnAuth 默认开 → session.user 携带，
    // guards.buildCaller 消费进 AuthCaller.mustChangePassword，布局层据此拦截。
    mustChangePassword: { type: "boolean", required: false, input: false } as const,
  };
}
