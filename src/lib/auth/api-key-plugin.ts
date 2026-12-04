/**
 * better-auth-ui api-key 客户端插件（registry 定制层）。
 *
 * 与上游 registry 的漂移（A-68 核对结论，2026-10-30）：
 * - **保留定制 1**：`securityCards` / `organizationCards` 指向本目录的本地组件
 *   （`@/components/auth/api-key/*`）而非 registry 默认实现——本地组件走项目 shadcn
 *   组件树（Item / Select / Dialog）与 `useServerTableState` 服务端分页态，替换会丢
 *   设计系统与表格状态；
 * - **保留定制 2**：`organizationCards` 仅在 `options.organization` 为真时贡献
 *   （上游无条件注册），避免未开启组织维度时出现空卡片；
 * - **与服务端契约**：`configurations` 必须与
 *   `src/lib/auth/api-key-server-plugin.ts` 的 `configId`（`default` / `organization`）
 *   一一对应，`keyExpiration` 档位（90/180/365 天 + 永不过期）两侧必须一致；
 *   组织 Key 卡片按 §9.1-4 保持可见（A-14 已修复，不再隐藏）。
 * 其余（localization / pageSize / hooks 形状）与 registry 保持同步，升级时对齐 diff。
 */
import { createAuthPlugin } from "@better-auth-ui/core";
import {
  type ApiKeyPluginOptions,
  apiKeyPlugin as coreApiKeyPlugin,
} from "@better-auth-ui/core/plugins/api-key";

import { ApiKeys } from "@/components/auth/api-key/api-keys";
import { OrganizationApiKeys } from "@/components/auth/api-key/organization-api-keys";

export const apiKeyPlugin = createAuthPlugin(
  coreApiKeyPlugin.id,
  (options: ApiKeyPluginOptions = {}) => {
    const core = coreApiKeyPlugin(options);

    return {
      ...core,
      securityCards: [ApiKeys],
      ...(core.organization ? { organizationCards: [OrganizationApiKeys] } : {}),
    };
  },
);
