import { t, type Dictionary } from "intlayer";

/**
 * 首页（P01）字典：欢迎语 + CTA + 核心特性。
 *
 * 字典 key：`home`（全局唯一，见 i18n 字典注册表）。
 * 消费方式：客户端组件通过 `useIntlayer("home")` 读取字段。
 */
const content = {
  key: "home",
  content: t({
    "zh-CN": {
      title: "欢迎使用 Open Template Base",
      description: "基于 Bun + Next.js 16 的国际化 SaaS 业务系统脚手架，开箱即用。",
      ctaPrimary: "开始使用",
      ctaSecondary: "登录",
      featureI18n: "三语国际化",
      featureI18nDesc: "zh-CN / zh-HK / en 三语开箱即用，intlayer 驱动",
      featureBun: "Bun + Next.js 16",
      featureBunDesc: "全栈现代化运行时与框架组合",
      featureAuth: "better-auth 认证",
      featureAuthDesc: "邮箱密码 + OAuth 联邦 + 2FA 全能力",
      featureApi: "oRPC API",
      featureApiDesc: "contract-first，自动生成 OpenAPI 文档",
    },
    "zh-HK": {
      title: "歡迎使用 Open Template Base",
      description: "基於 Bun + Next.js 16 嘅國際化 SaaS 業務系統腳手架，即開即用。",
      ctaPrimary: "開始使用",
      ctaSecondary: "登入",
      featureI18n: "三語國際化",
      featureI18nDesc: "zh-CN / zh-HK / en 三語即開即用，intlayer 驅動",
      featureBun: "Bun + Next.js 16",
      featureBunDesc: "全棧現代化運行時與框架組合",
      featureAuth: "better-auth 認證",
      featureAuthDesc: "郵箱密碼 + OAuth 聯邦 + 2FA 全能力",
      featureApi: "oRPC API",
      featureApiDesc: "contract-first，自動生成 OpenAPI 文檔",
    },
    en: {
      title: "Welcome to Open Template Base",
      description:
        "Internationalization-first SaaS scaffold powered by Bun + Next.js 16, ready to go.",
      ctaPrimary: "Get Started",
      ctaSecondary: "Sign In",
      featureI18n: "Trilingual i18n",
      featureI18nDesc: "zh-CN / zh-HK / en out of the box, powered by intlayer",
      featureBun: "Bun + Next.js 16",
      featureBunDesc: "Modern full-stack runtime and framework",
      featureAuth: "better-auth Authentication",
      featureAuthDesc: "Email/password + OAuth federation + 2FA",
      featureApi: "oRPC API",
      featureApiDesc: "Contract-first with auto-generated OpenAPI docs",
    },
  }),
} satisfies Dictionary;

export default content;
