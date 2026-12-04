/**
 * 邮件模板三语文案（zh-CN / zh-HK / en）。
 *
 * Better Auth UI 的 React Email 组件默认仅提供英文文案；本模块按收件人语言
 * 偏好（`users.locale`）或管理端默认语言（`email.defaultLocale`）注入
 * `localization` 覆盖。英文直接使用组件内置默认值（返回 `undefined`），
 * 避免维护一份与上游漂移的英文副本。
 *
 * @remarks 键名与官方组件 `static localization` 一一对应；新增模板时只需在
 * 对应 scenario 映射中补齐两种中文，缺失时自动回落英文。同一场景的简繁文案
 * 成对声明（`m(简, 繁)`）；跨场景共用的页脚/链接说明集中在 `baseCopy`，
 * 场景内只声明差异文案，避免平行结构重复。
 */
import type { EmailScenarioKey } from "./domain";

/** 邮件支持的界面语言（与 intlayer 主语言集合一致） */
export const EMAIL_LOCALE_VALUES = ["zh-CN", "zh-HK", "en"] as const;
export type EmailLocale = (typeof EMAIL_LOCALE_VALUES)[number];

/** 管理端默认语言（未配置时） */
export const DEFAULT_EMAIL_LOCALE: EmailLocale = "zh-CN";

type LocalizationOverrides = Record<string, string>;
type LocalePair = { "zh-CN": string; "zh-HK": string };
type ScenarioCopy = Record<string, LocalePair>;

/** 简繁文案对。 */
function m(zhCN: string, zhHK: string): LocalePair {
  return { "zh-CN": zhCN, "zh-HK": zhHK };
}

/**
 * 归一化任意语言标记为受支持的邮件语言。
 *
 * @param value - 原始 locale（如 `zh`、`zh-TW`、`en-US`）
 * @param fallback - 无法识别时的回落值
 * @returns 受支持的邮件语言
 */
export function resolveEmailLocale(
  value: string | null | undefined,
  fallback: EmailLocale,
): EmailLocale {
  if (!value) return fallback;
  const normalized = value.trim();
  if (normalized === "zh-CN" || normalized === "zh-HK" || normalized === "en") return normalized;
  if (normalized.toLowerCase().startsWith("zh")) {
    return normalized.toLowerCase().includes("hk") || normalized.toLowerCase().includes("tw")
      ? "zh-HK"
      : "zh-CN";
  }
  if (normalized.toLowerCase().startsWith("en")) return "en";
  return fallback;
}

/**
 * 跨场景共用文案（页脚、复制链接、有效期提示）。
 *
 * @remarks 官方模板对未使用的 key 不会渲染，因此可安全整组下发。
 */
const baseCopy: ScenarioCopy = {
  LOGO: m("站点标志", "網站標誌"),
  OR_COPY_AND_PASTE_URL: m("或将以下链接复制到浏览器中打开：", "或將以下連結複製到瀏覽器中開啟："),
  THIS_LINK_EXPIRES_IN_MINUTES: m(
    "该链接将在 {expirationMinutes} 分钟后失效。",
    "該連結將於 {expirationMinutes} 分鐘後失效。",
  ),
  EMAIL_SENT_BY: m("本邮件由 {appName} 发送。", "本郵件由 {appName} 發送。"),
  IF_YOU_DIDNT_REQUEST_THIS_EMAIL: m(
    "如果并非你本人发起该请求，可忽略本邮件。可能是他人误填了你的邮箱地址。",
    "如非你本人發起此請求，可忽略本郵件。可能是他人誤填了你的電郵地址。",
  ),
  POWERED_BY_BETTER_AUTH: m("由 {betterAuth} 提供支持", "由 {betterAuth} 提供支援"),
};

/**
 * 场景文案 = 共用文案 + 场景差异文案。
 *
 * @param specific - 场景独有 key
 * @returns 合并后的场景文案
 */
function withBase(specific: ScenarioCopy): ScenarioCopy {
  return { ...baseCopy, ...specific };
}

const messages: Partial<Record<EmailScenarioKey, ScenarioCopy>> = {
  email_verification: withBase({
    VERIFY_YOUR_EMAIL_ADDRESS: m("验证你的邮箱地址", "驗證你的電郵地址"),
    CLICK_BUTTON_TO_VERIFY_EMAIL: m(
      "请点击下方按钮，验证你的 {appName} 账号邮箱地址 {emailAddress}。",
      "請點擊下方按鈕，驗證你的 {appName} 帳戶電郵地址 {emailAddress}。",
    ),
    VERIFY_EMAIL_ADDRESS: m("验证邮箱地址", "驗證電郵地址"),
  }),
  password_reset: withBase({
    RESET_YOUR_PASSWORD: m("重置你的password", "重設你的password"),
    WE_RECEIVED_REQUEST_TO_RESET_PASSWORD: m(
      "我们收到了重置你的 {appName} 账号 {email} password的请求。",
      "我們收到重設你的 {appName} 帳戶 {email} password的請求。",
    ),
    RESET_PASSWORD: m("重置password", "重設password"),
    IF_YOU_DIDNT_REQUEST_PASSWORD_RESET: m(
      "如果并非你本人请求重置password，可忽略本邮件，你的password不会被更改。",
      "如非你本人請求重設password，可忽略本郵件，你的password不會被更改。",
    ),
  }),
  change_email_confirmation: withBase({
    CONFIRM_EMAIL_CHANGE: m("确认更换邮箱", "確認更換電郵"),
    EMAIL_CHANGE_REQUESTED: m(
      "有人请求更换你的 {appName} 账号邮箱地址。",
      "有人請求更換你的 {appName} 帳戶電郵地址。",
    ),
    CURRENT_EMAIL: m("当前邮箱：", "目前電郵："),
    NEW_EMAIL: m("新邮箱：", "新電郵："),
    APPROVE_EMAIL_CHANGE: m("批准更换邮箱", "批准更換電郵"),
    IF_YOU_DIDNT_REQUEST_EMAIL_CHANGE: m(
      "如果并非你本人请求更换邮箱，可忽略本邮件，你的邮箱地址保持不变。",
      "如非你本人請求更換電郵，可忽略本郵件，你的電郵地址保持不變。",
    ),
  }),
  delete_account_verification: withBase({
    ACCOUNT_DELETION_REQUESTED: m("收到注销账号请求", "收到註銷帳戶請求"),
    CONFIRM_ACCOUNT_DELETION: m("确认注销账号", "確認註銷帳戶"),
    WE_RECEIVED_ACCOUNT_DELETION_REQUEST: m(
      "我们收到了永久注销你的 {appName} 账号的请求。",
      "我們收到永久註銷你的 {appName} 帳戶的請求。",
    ),
    ACCOUNT: m("账号：", "帳戶："),
    DELETION_IS_PERMANENT: m(
      "注销后将永久删除账号数据，且无法恢复。",
      "註銷後將永久刪除帳戶資料，且無法復原。",
    ),
    DELETE_MY_ACCOUNT: m("注销我的账号", "註銷我的帳戶"),
    THIS_LINK_EXPIRES_IN_HOURS: m(
      "该链接将在 {expirationHours} 小时后失效。",
      "該連結將於 {expirationHours} 小時後失效。",
    ),
    IF_YOU_DIDNT_REQUEST_ACCOUNT_DELETION: m(
      "如果并非你本人请求注销账号，可忽略本邮件，账号将保持正常。",
      "如非你本人請求註銷帳戶，可忽略本郵件，帳戶將保持正常。",
    ),
  }),
  password_changed: withBase({
    YOUR_PASSWORD_HAS_BEEN_CHANGED: m("你的password已更改", "你的password已更改"),
    PASSWORD_CHANGED_SUCCESSFULLY: m("password修改成功", "password修改成功"),
    PASSWORD_FOR_YOUR_ACCOUNT_CHANGED: m(
      "你的 {appName} 账号 {userEmail} 的password已成功修改。",
      "你的 {appName} 帳戶 {userEmail} 的password已成功修改。",
    ),
    CHANGED_AT: m("修改时间", "修改時間"),
    IF_YOU_MADE_THIS_CHANGE: m(
      "如果这是你本人的操作，可忽略本邮件，账号安全不受影响。",
      "如這是你的本人操作，可忽略本郵件，帳戶安全不受影響。",
    ),
    I_DIDNT_MAKE_THIS_CHANGE: m("这不是我的操作", "這不是我的操作"),
    IF_YOU_DIDNT_AUTHORIZE_THIS_CHANGE: m(
      "如果并非你本人授权该修改，请立即联系支持 {supportEmail} 保护账号安全。",
      "如非你本人授權此修改，請立即聯絡支援 {supportEmail} 保護帳戶安全。",
    ),
  }),
  email_changed: withBase({
    YOUR_EMAIL_ADDRESS_HAS_BEEN_CHANGED: m("你的邮箱地址已更改", "你的電郵地址已更改"),
    EMAIL_ADDRESS_CHANGED: m("邮箱地址已更改", "電郵地址已更改"),
    EMAIL_ADDRESS_FOR_YOUR_ACCOUNT_CHANGED: m(
      "你的 {appName} 账号邮箱地址已更改。",
      "你的 {appName} 帳戶電郵地址已更改。",
    ),
    PREVIOUS_EMAIL: m("原邮箱：", "原電郵："),
    NEW_EMAIL: m("新邮箱：", "新電郵："),
    IF_YOU_MADE_THIS_CHANGE: m(
      "如果这是你本人的操作，可忽略本邮件。",
      "如這是你的本人操作，可忽略本郵件。",
    ),
    I_DIDNT_MAKE_THIS_CHANGE: m("这不是我的操作", "這不是我的操作"),
    IF_YOU_DIDNT_AUTHORIZE_THIS_CHANGE: m(
      "如果并非你本人授权该更改，请立即联系支持 {supportEmail} 保护账号安全。",
      "如非你本人授權此更改，請立即聯絡支援 {supportEmail} 保護帳戶安全。",
    ),
  }),
  magic_link: withBase({
    SIGN_IN_TO_APP_NAME: m("登录 {appName}", "登入 {appName}"),
    SIGN_IN_TO_YOUR_ACCOUNT: m("登录你的账号", "登入你的帳戶"),
    YOUR_ACCOUNT: m("你的账号", "你的帳戶"),
    CLICK_BUTTON_TO_SIGN_IN: m(
      "请点击下方按钮登录你的账号 {emailAddress}。",
      "請點擊下方按鈕登入你的帳戶 {emailAddress}。",
    ),
  }),
  email_otp: withBase({
    YOUR_VERIFICATION_CODE_IS_CODE: m(
      "你的验证码是 {verificationCode}",
      "你的驗證碼是 {verificationCode}",
    ),
    VERIFY_YOUR_EMAIL: m("验证你的邮箱", "驗證你的電郵"),
    WE_NEED_TO_VERIFY_YOUR_EMAIL_ADDRESS: m(
      "我们需要先验证你的邮箱地址 {email}，才能访问你的 {appName} 账号。请在浏览器窗口中输入下方验证码。",
      "我們需要先驗證你的電郵地址 {email}，才能存取你的 {appName} 帳戶。請在瀏覽器視窗中輸入下方驗證碼。",
    ),
    THIS_CODE_EXPIRES_IN_MINUTES: m(
      "该验证码将在 {expirationMinutes} 分钟后失效。",
      "該驗證碼將於 {expirationMinutes} 分鐘後失效。",
    ),
  }),
  organization_invitation: withBase({
    YOU_RE_INVITED_TO_ORGANIZATION: m(
      "你受邀加入 {organizationName}",
      "你受邀加入 {organizationName}",
    ),
    YOU_RE_INVITED: m("你收到一份邀请", "你收到一份邀請"),
    ORGANIZATION_LOGO: m("组织标志", "組織標誌"),
    INVITED_TO_JOIN_ORGANIZATION: m(
      "{inviterName}（{inviterEmail}）邀请你以 {role} 身份加入 {appName} 上的 {organizationName}。",
      "{inviterName}（{inviterEmail}）邀請你以 {role} 身份加入 {appName} 上的 {organizationName}。",
    ),
    ACCEPT_INVITATION: m("接受邀请", "接受邀請"),
    VIEW_INVITATION: m("查看邀请", "查看邀請"),
    THIS_INVITATION_EXPIRES_IN_HOURS: m(
      "该邀请将在 {expirationHours} 小时后失效。",
      "該邀請將於 {expirationHours} 小時後失效。",
    ),
    IF_YOU_DIDNT_EXPECT_THIS_INVITATION: m(
      "如果你并未预期收到该邀请，可忽略本邮件。",
      "如你並未預期收到該邀請，可忽略本郵件。",
    ),
  }),
  new_device: withBase({
    NEW_SIGN_IN_DETECTED: m("检测到新设备登录", "偵測到新裝置登入"),
    NEW_SIGN_IN_TO_YOUR_ACCOUNT: m(
      "我们检测到有不受信任的设备登录了你的 {appName} 账号 {userEmail}。",
      "我們偵測到有不受信任的裝置登入了你的 {appName} 帳戶 {userEmail}。",
    ),
    DEVICE_DETAILS: m("设备详情", "裝置詳情"),
    BROWSER: m("浏览器", "瀏覽器"),
    OPERATING_SYSTEM: m("操作系统", "作業系統"),
    LOCATION: m("位置", "位置"),
    IP_ADDRESS: m("IP 地址", "IP 位址"),
    TIME: m("时间", "時間"),
    IF_THIS_WAS_YOU: m(
      "如果这是你本人的操作，可忽略本邮件。如非本人操作，请立即保护账号安全。",
      "如這是你本人的操作，可忽略本郵件。如非本人操作，請立即保護帳戶安全。",
    ),
    SECURE_MY_ACCOUNT: m("保护我的账号", "保護我的帳戶"),
    IF_YOU_DIDNT_SIGN_IN: m(
      "如果并非你本人登录，请立即联系支持 {supportEmail} 保护账号安全。",
      "如非你本人登入，請立即聯絡支援 {supportEmail} 保護帳戶安全。",
    ),
  }),
};

/**
 * 取指定场景 + 语言的模板文案覆盖。
 *
 * @param scenario - 邮件场景
 * @param locale - 归一化后的邮件语言
 * @returns 需覆盖的文案；英文返回 `undefined`（使用组件内置英文）
 */
export function getEmailLocalization(
  scenario: EmailScenarioKey,
  locale: EmailLocale,
): LocalizationOverrides | undefined {
  if (locale === "en") return undefined;
  const copy = messages[scenario];
  if (!copy) return undefined;
  return Object.fromEntries(
    Object.entries(copy).map(([key, pair]) => [key, pair[locale]] as const),
  );
}
