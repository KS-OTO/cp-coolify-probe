import { createAuthPlugin } from "@better-auth-ui/core";
import {
  deleteUserPlugin as coreDeleteUserPlugin,
  type DeleteUserPluginOptions,
} from "@better-auth-ui/core/plugins/delete-user";

import { DangerZone } from "@/components/auth/delete-user/danger-zone";

/**
 * 删除账号 UI 插件（官方 `delete-user` 复制件 + 本项目危险区卡片）。
 *
 * @remarks **定制点（相对 @better-auth-ui/core 1.7.32 registry 复制件）**：
 * 上游包装件曾强制 `sendDeleteAccountVerification: true`（假定服务端恒走邮件确认），
 * 与 `cfg:280-288` 的装配门（`Boolean(emailOutbox)`）**不同源**：在无邮件投递能力的
 * 环境里 UI 声称「已发确认邮件」而服务端语义未知，最坏情况是不可逆删除且无二次确认
 * （00-summary F-03 / A-34 / A-41）。现改为**由调用方注入**：`AuthDataProvider` 传入
 * 镜像服务端的 `capabilities.deleteVerificationEnabled`（`@/lib/auth/capabilities.ts`），
 * 包装件不再自行填默认 true，也不再读任何 env。
 * 上游若把该标志改为纯参数透传，本包装件即可回归上游。
 *
 * @param options - 官方 `DeleteUserPluginOptions`（`sendDeleteAccountVerification` 必由能力面传入）
 * @returns 注册用插件对象（含 `securityCards: [DangerZone]`）
 */
export const deleteUserPlugin = createAuthPlugin(
  coreDeleteUserPlugin.id,
  (options: DeleteUserPluginOptions = {}) => ({
    ...coreDeleteUserPlugin(options),
    securityCards: [DangerZone],
  }),
);
