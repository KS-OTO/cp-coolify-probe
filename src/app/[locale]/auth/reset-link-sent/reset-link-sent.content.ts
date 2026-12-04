import { t, type Dictionary } from "intlayer";

/**
 * 重置链接已发送页字典（auth-reset-link-sent）
 */
const content = {
  key: "auth-reset-link-sent",
  content: t({
    "zh-CN": {
      title: "重置链接已发送",
      subtitle: "请查收您的邮箱",
    },
    "zh-HK": {
      title: "重置鏈接已發送",
      subtitle: "請查收您的郵箱",
    },
    en: {
      title: "Reset Link Sent",
      subtitle: "Check your inbox",
    },
  }),
} satisfies Dictionary;

export default content;
