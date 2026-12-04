import { t, type Dictionary } from "intlayer";

/**
 * 注册页字典（auth-sign-up）
 *
 * v2.2.5：注册开关与注册方式文案（C18/C19/C20）
 */
const content = {
  key: "auth-sign-up",
  content: t({
    "zh-CN": {
      title: "注册",
      subtitle: "创建账号，30 秒上手",
      registrationDisabled: "注册已关闭",
      registrationDisabledHint: "如需创建账号，请联系系统管理员",
      registrationIdentifierUsername: "本平台使用用户名作为唯一账号标识",
    },
    "zh-HK": {
      title: "註冊",
      subtitle: "創建帳號，30 秒上手",
      registrationDisabled: "註冊已關閉",
      registrationDisabledHint: "如需建立帳號，請聯絡系統管理員",
      registrationIdentifierUsername: "本平台使用用戶名稱作為唯一帳號標識",
    },
    en: {
      title: "Sign Up",
      subtitle: "Create your account in 30 seconds",
      registrationDisabled: "Registration is closed",
      registrationDisabledHint: "Please contact the system administrator to create an account",
      registrationIdentifierUsername:
        "This platform uses username as the unique account identifier",
    },
  }),
} satisfies Dictionary;

export default content;
