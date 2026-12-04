import { Locales, type IntlayerConfig } from "intlayer";

/**
 * intlayer 多语言翻译配置
 *
 * - 翻译库：intlayer（v9，锁定版本）
 * - AI 翻译：DeepSeek v4-flash
 * - 默认语言：中文简体（zh-CN）
 * - 路由：prefix-all 模式——所有语言带 URL 前缀，无前缀路径由 intlayerProxy
 *   按「cookie → Accept-Language → defaultLocale」检测后 302 重定向
 *
 * @remarks
 * - 本文件是 locale 的唯一事实源；客户端白名单（src/lib/i18n/locales.ts）由
 *   `bun run i18n:validate` 的漂移校验保证一致。
 * - 新增语言只需改 `locales` 数组；`requiredLocales` 为强制翻译语言。
 */
const config: IntlayerConfig = {
  internationalization: {
    locales: [
      Locales.CHINESE_SIMPLIFIED_CHINA, // zh-CN
      Locales.CHINESE_HONG_KONG, // zh-HK
      Locales.ENGLISH, // en
    ],
    defaultLocale: Locales.CHINESE_SIMPLIFIED_CHINA,
    requiredLocales: [Locales.CHINESE_SIMPLIFIED_CHINA, Locales.ENGLISH],
    strictMode: "strict",
  },
  routing: {
    mode: "prefix-all",
    enableProxy: true,
    storage: ["cookie", "header"],
  },
  ai: {
    provider: "deepseek",
    model: "deepseek-v4-flash",
    apiKey: process.env.DEEPSEEK_API_KEY ?? "",
    applicationContext: "本项目为国际化 SaaS 通用模板系统。请保持专业、简洁、准确。",
  },
  editor: {
    // 固定关闭可视化编辑器：开启后 `useIntlayer` 走编辑器分支返回 `IntlayerNode`
    // （`number & { value }`），所有字符串 prop（aria-label/title/placeholder）都
    // 失去 `string` 兼容性；且生成物随 NODE_ENV 漂移——dev 开启、CI 关闭，同一份
    // 代码 typecheck 时红时绿。本项目未使用 Intlayer 编辑器。
    enabled: false,
  },
} satisfies IntlayerConfig;

export default config;
