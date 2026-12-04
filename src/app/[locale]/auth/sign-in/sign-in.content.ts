import { t, type Dictionary } from "intlayer";

/**
 * 登录页字典（auth-sign-in）
 *
 * OCR-M1：oauthErrorHint 为 OAuth 判定拒绝后的模糊提示（真实错误码仅审计，
 * 客户端只见通用文案，不泄露判定细节）。
 */
const content = {
  key: "auth-sign-in",
  content: t({
    "zh-CN": {
      title: "登录",
      subtitle: "欢迎回来，请登录您的账号",
      oauthErrorHint: "登录未完成，请重试或联系管理员",
    },
    "zh-HK": {
      title: "登入",
      subtitle: "歡迎回來，請登入您的帳號",
      oauthErrorHint: "登入未完成，請重試或聯絡管理員",
    },
    en: {
      title: "Sign In",
      subtitle: "Welcome back, please sign in to your account",
      oauthErrorHint: "Sign-in did not complete. Please try again or contact an administrator",
    },
  }),
} satisfies Dictionary;

export default content;
