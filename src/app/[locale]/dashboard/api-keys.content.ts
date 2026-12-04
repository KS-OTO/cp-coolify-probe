import { t, type Dictionary } from "intlayer";

/**
 * dashboard 用户侧 API Key 字典（api-keys）。
 *
 * 供 api-keys-view 复用组件在 dashboard 上下文渲染吊销确认交互；
 * admin 侧同构文案见 `src/app/[locale]/admin/api-keys/api-keys.content.ts`（admin-api-keys）。
 *
 * 背景：#143 将视图组件抽为双上下文复用（dictionary prop = "admin-api-keys" | "api-keys"），
 * 但 dashboard 侧字典漏建，导致干净构建的 typecheck 失败（issue #130 主流程验证发现）。
 */
const apiKeysContent = {
  key: "api-keys",
  content: {
    actionRevoke: t({
      "zh-CN": "吊销",
      "zh-HK": "撤銷",
      en: "Revoke",
    }),
    confirmRevokeTitle: t({
      "zh-CN": "确认吊销此 API Key？",
      "zh-HK": "確認撤銷此 API Key？",
      en: "Revoke this API key?",
    }),
    confirmRevokeDesc: t({
      "zh-CN": "吊销后该 Key 将立即失效，且无法恢复。",
      "zh-HK": "撤銷後該 Key 將即時失效，且無法復原。",
      en: "The key will be revoked immediately and cannot be restored.",
    }),
    cancel: t({
      "zh-CN": "取消",
      "zh-HK": "取消",
      en: "Cancel",
    }),
    revoking: t({
      "zh-CN": "吊销中...",
      "zh-HK": "撤銷中...",
      en: "Revoking...",
    }),
  },
} satisfies Dictionary;

export default apiKeysContent;
