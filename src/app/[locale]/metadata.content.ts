import { t, type Dictionary } from "intlayer";

/**
 * 全局 metadata 文案（SEO 三语字典）。
 *
 * - key：`metadata`（注册表全局唯一，由 Agent C 拥有）
 * - 消费方：主 agent 在 `src/app/[locale]/layout.tsx` 的 `generateMetadata`
 *   中通过 `useIntlayer("metadata")` 读取 title / description。
 * - en 描述为 SEO 友好的完整英文句子（含 Bun / Next.js / i18n 关键词），
 *   非中文直译。
 */
const metadataContent = {
  key: "metadata",
  content: {
    title: t({
      "zh-CN": "Open Template Base - 国际化 SaaS 业务系统脚手架",
      "zh-HK": "Open Template Base - 國際化 SaaS 業務系統腳手架",
      en: "Open Template Base - Internationalization-first SaaS Scaffold",
    }),
    description: t({
      "zh-CN":
        "Open Template Base 是基于 Bun + Next.js 16 的国际化 SaaS 业务系统脚手架：内置多语言、认证、后台管理与审计日志能力，开箱即用。",
      "zh-HK":
        "Open Template Base 係基於 Bun + Next.js 16 嘅國際化 SaaS 業務系統腳手架：內置多語言、認證、後台管理與審計日誌能力，即開即用。",
      en: "Open Template Base is an internationalization-first SaaS scaffold powered by Bun and Next.js 16. It ships with built-in multilingual support, authentication, admin management, and audit logging, ready to build on.",
    }),
  },
} satisfies Dictionary;

export default metadataContent;
