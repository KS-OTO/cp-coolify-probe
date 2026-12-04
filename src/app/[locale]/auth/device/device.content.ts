import { t, type Dictionary } from "intlayer";

/**
 * 设备授权审批页字典（auth-device）。
 *
 * 官方 better-auth-ui 设备插件自带 16 个 localization 键（标题/说明/按钮/结果态），
 * 本字典只补充官方没有的**页面级**文案：
 * - 元数据（title / subtitle）；
 * - 审批详情字段（client_id / scope / status 标签与空态）；
 * - 错误分类文案（过期 / 已处理 / 无权限 / 通用失败）；
 * - 未登录引导（页面守卫兜底）。
 *
 * 消费方：`src/app/[locale]/auth/device/page.tsx`（metadata）与
 * `src/components/auth/device/device-approval.tsx`（页面正文）。
 */
const content = {
  key: "auth-device",
  content: t({
    "zh-CN": {
      title: "设备授权",
      subtitle: "输入设备上显示的验证码，确认后即可让该设备登录你的账号",
      loginRequiredTitle: "请先登录",
      loginRequiredDescription: "批准设备前需要先登录你的账号。登录后回到本页重新输入验证码。",
      clientIdLabel: "客户端",
      clientIdUnknown: "未提供",
      scopeLabel: "授权范围",
      scopeEmpty: "默认权限",
      statusLabel: "状态",
      statusPending: "待审批",
      expiredCode: "验证码已过期，请在设备上重新发起授权。",
      alreadyProcessed: "该验证码已被处理，请在设备上重新发起授权。",
      notAuthorized: "你无权处理该验证码，请确认当前登录账号。",
      verifyCodeFailed: "验证码校验失败，请稍后重试。",
      approveFailed: "批准失败，请稍后重试。",
      denyFailed: "拒绝失败，请稍后重试。",
    },
    "zh-HK": {
      title: "裝置授權",
      subtitle: "輸入裝置上顯示的驗證碼，確認後即可讓該裝置登入你的帳號",
      loginRequiredTitle: "請先登入",
      loginRequiredDescription: "批准裝置前需要先登入你的帳號。登入後回到本頁重新輸入驗證碼。",
      clientIdLabel: "用戶端",
      clientIdUnknown: "未提供",
      scopeLabel: "授權範圍",
      scopeEmpty: "預設權限",
      statusLabel: "狀態",
      statusPending: "待審批",
      expiredCode: "驗證碼已過期，請在裝置上重新發起授權。",
      alreadyProcessed: "該驗證碼已被處理，請在裝置上重新發起授權。",
      notAuthorized: "你無權處理該驗證碼，請確認目前登入的帳號。",
      verifyCodeFailed: "驗證碼校驗失敗，請稍後重試。",
      approveFailed: "批准失敗，請稍後重試。",
      denyFailed: "拒絕失敗，請稍後重試。",
    },
    en: {
      title: "Device Authorization",
      subtitle:
        "Enter the code shown on your device to let it sign in to your account after approval",
      loginRequiredTitle: "Sign in required",
      loginRequiredDescription:
        "You need to sign in before approving a device. After signing in, return to this page and enter the code again.",
      clientIdLabel: "Client",
      clientIdUnknown: "Not provided",
      scopeLabel: "Scope",
      scopeEmpty: "Default access",
      statusLabel: "Status",
      statusPending: "Pending approval",
      expiredCode: "This code has expired. Start a new authorization request on your device.",
      alreadyProcessed:
        "This code has already been processed. Start a new authorization request on your device.",
      notAuthorized:
        "You are not allowed to handle this code. Check the account you are signed in with.",
      verifyCodeFailed: "Could not verify the code. Please try again later.",
      approveFailed: "Could not approve the device. Please try again later.",
      denyFailed: "Could not deny the device. Please try again later.",
    },
  }),
} satisfies Dictionary;

export default content;
