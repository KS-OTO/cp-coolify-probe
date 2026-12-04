import { t, type Dictionary } from "intlayer";

/**
 * 重置密码页字典（auth-reset-password）
 */
const content = {
  key: "auth-reset-password",
  content: t({
    "zh-CN": {
      title: "重置密码",
      subtitle: "设置您的新密码",
    },
    "zh-HK": {
      title: "重置密碼",
      subtitle: "設置您的新密碼",
    },
    en: {
      title: "Reset Password",
      subtitle: "Set your new password",
    },
  }),
} satisfies Dictionary;

export default content;
