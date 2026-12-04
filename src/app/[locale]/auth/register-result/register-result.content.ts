import { t, type Dictionary } from "intlayer";

/**
 * 注册成功页字典（auth-register-result）
 */
const content = {
  key: "auth-register-result",
  content: t({
    "zh-CN": {
      title: "注册成功",
      subtitle: "验证邮件已发送至您的邮箱，请点击邮件中的链接完成验证",
      openEmail: "打开邮箱",
      signInNow: "去登录",
    },
    "zh-HK": {
      title: "註冊成功",
      subtitle: "驗證郵件已發送至您的郵箱，請點擊郵件中的鏈接完成驗證",
      openEmail: "打開郵箱",
      signInNow: "去登入",
    },
    en: {
      title: "Registration Successful",
      subtitle: "A verification email has been sent. Click the link in the email to verify.",
      openEmail: "Open Email",
      signInNow: "Sign In Now",
    },
  }),
} satisfies Dictionary;

export default content;
