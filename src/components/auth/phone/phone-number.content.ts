import { t, type Dictionary } from "intlayer";

/**
 * 手机号绑定卡片字典（auth-phone）。
 *
 * 覆盖发送验证码 → 输入验证码 → 绑定/换绑全流程的按钮、状态与错误文案
 * （zh-CN / zh-HK / en 三语）。错误文案按 better-auth 官方错误码映射，
 * 未识别码回落通用文案（不泄露服务端细节）。
 */
const authPhoneContent = {
  key: "auth-phone",
  content: {
    title: t({ "zh-CN": "手机号", "zh-HK": "手機號", en: "Phone number" }),
    description: t({
      "zh-CN": "绑定手机号后可用于接收安全通知，并支持短信验证码换绑",
      "zh-HK": "綁定手機號後可用於接收安全通知，並支援短訊驗證碼換綁",
      en: "Bind a phone number to receive security notices and switch numbers by SMS code",
    }),
    currentLabel: t({ "zh-CN": "当前手机号", "zh-HK": "目前手機號", en: "Current number" }),
    notBound: t({ "zh-CN": "未绑定", "zh-HK": "未綁定", en: "Not bound" }),
    verified: t({ "zh-CN": "已验证", "zh-HK": "已驗證", en: "Verified" }),
    unverified: t({ "zh-CN": "未验证", "zh-HK": "未驗證", en: "Unverified" }),
    bindTitle: t({ "zh-CN": "绑定手机号", "zh-HK": "綁定手機號", en: "Bind phone number" }),
    phoneLabel: t({ "zh-CN": "手机号", "zh-HK": "手機號", en: "Phone number" }),
    phonePlaceholder: t({
      "zh-CN": "请输入 11 位手机号",
      "zh-HK": "請輸入 11 位手機號",
      en: "Enter an 11-digit mobile number",
    }),
    codeLabel: t({ "zh-CN": "验证码", "zh-HK": "驗證碼", en: "Verification code" }),
    codePlaceholder: t({
      "zh-CN": "请输入 6 位验证码",
      "zh-HK": "請輸入 6 位驗證碼",
      en: "Enter the 6-digit code",
    }),
    sendCode: t({ "zh-CN": "发送验证码", "zh-HK": "發送驗證碼", en: "Send code" }),
    sending: t({ "zh-CN": "发送中…", "zh-HK": "發送中…", en: "Sending…" }),
    resend: t({ "zh-CN": "重新发送", "zh-HK": "重新發送", en: "Resend" }),
    verify: t({ "zh-CN": "确认绑定", "zh-HK": "確認綁定", en: "Confirm" }),
    verifying: t({ "zh-CN": "提交中…", "zh-HK": "提交中…", en: "Submitting…" }),
    cancel: t({ "zh-CN": "取消", "zh-HK": "取消", en: "Cancel" }),
    changePhone: t({ "zh-CN": "更换", "zh-HK": "更換", en: "Change" }),
    codeSent: t({
      "zh-CN": "验证码已发送，请查看短信",
      "zh-HK": "驗證碼已發送，請查看短訊",
      en: "Code sent — check your messages",
    }),
    bound: t({ "zh-CN": "手机号绑定成功", "zh-HK": "手機號綁定成功", en: "Phone number bound" }),
    errInvalidPhone: t({
      "zh-CN": "请输入正确的 11 位手机号",
      "zh-HK": "請輸入正確的 11 位手機號",
      en: "Enter a valid 11-digit mobile number",
    }),
    errInvalidCode: t({
      "zh-CN": "验证码不正确",
      "zh-HK": "驗證碼不正確",
      en: "The verification code is incorrect",
    }),
    errExpired: t({
      "zh-CN": "验证码已过期，请重新获取",
      "zh-HK": "驗證碼已過期，請重新獲取",
      en: "The code has expired — request a new one",
    }),
    errTooManyAttempts: t({
      "zh-CN": "尝试次数过多，请重新获取验证码",
      "zh-HK": "嘗試次數過多，請重新獲取驗證碼",
      en: "Too many attempts — request a new code",
    }),
    errPhoneExists: t({
      "zh-CN": "该手机号已被其他账号绑定",
      "zh-HK": "該手機號已被其他帳號綁定",
      en: "This number is already linked to another account",
    }),
    errChannelUnavailable: t({
      "zh-CN": "短信通道暂不可用，请联系管理员",
      "zh-HK": "短訊通道暫不可用，請聯繫管理員",
      en: "SMS channel unavailable — contact an administrator",
    }),
    errGeneric: t({
      "zh-CN": "操作失败，请稍后重试",
      "zh-HK": "操作失敗，請稍後重試",
      en: "Something went wrong — try again later",
    }),
  },
} satisfies Dictionary;

export default authPhoneContent;
