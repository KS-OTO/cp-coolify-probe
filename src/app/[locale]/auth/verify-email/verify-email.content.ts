import { t, type Dictionary } from "intlayer";

/**
 * 邮箱验证页字典（auth-verify-email）
 */
const content = {
  key: "auth-verify-email",
  content: t({
    "zh-CN": {
      title: "邮箱验证",
      subtitle: "验证您的邮箱以完成注册",
    },
    "zh-HK": {
      title: "郵箱驗證",
      subtitle: "驗證您的郵箱以完成註冊",
    },
    en: {
      title: "Verify Email",
      subtitle: "Verify your email to complete registration",
    },
  }),
} satisfies Dictionary;

export default content;
