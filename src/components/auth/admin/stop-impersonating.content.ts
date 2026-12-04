import { t, type Dictionary } from "intlayer";

/**
 * 代登录提示条字典（admin-impersonation）。
 *
 * 服务端 admin 插件开启代登录后，被代登录账号的页面顶部出现固定提示条；
 * 三语文案集中于此（登录提示、结束按钮与结果 toast）。
 */
const adminImpersonationContent = {
  key: "admin-impersonation",
  content: {
    banner: t({
      "zh-CN": "你正以该用户的身份浏览（管理员代登录会话）",
      "zh-HK": "你正以該用戶的身份瀏覽（管理員代登入工作階段）",
      en: "You are viewing this account as an impersonated session",
    }),
    stopImpersonating: t({
      "zh-CN": "结束代登录",
      "zh-HK": "結束代登入",
      en: "Stop impersonating",
    }),
    stopped: t({
      "zh-CN": "已结束代登录，正在返回管理员账号",
      "zh-HK": "已結束代登入，正在返回管理員帳號",
      en: "Impersonation ended — returning to your admin account",
    }),
    stopFailed: t({
      "zh-CN": "结束代登录失败，请重试",
      "zh-HK": "結束代登入失敗，請重試",
      en: "Could not stop impersonating. Please try again.",
    }),
  },
} satisfies Dictionary;

export default adminImpersonationContent;
