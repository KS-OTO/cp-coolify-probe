import { t, type Dictionary } from "intlayer";

/**
 * 忘记密码页字典（auth-forgot-password）
 */
const content = {
  key: "auth-forgot-password",
  content: t({
    "zh-CN": {
      title: "忘记密码",
      subtitle: "输入邮箱，我们将发送重置链接",
    },
    "zh-HK": {
      title: "忘記密碼",
      subtitle: "輸入郵箱，我們將發送重置鏈接",
    },
    en: {
      title: "Forgot Password",
      subtitle: "Enter your email and we'll send a reset link",
    },
  }),
} satisfies Dictionary;

export default content;
