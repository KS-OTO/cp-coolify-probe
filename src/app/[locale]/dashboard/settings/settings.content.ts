import { t, type Dictionary } from "intlayer";

/**
 * 个人设置组字典（settings）。
 *
 * 覆盖设置组路由层（布局 / 统一 Tab 导航 / 加载骨架）与业务定制页（偏好设置、
 * 最近登录自助视图）的全部静态文案：
 * - layout：页面标题 / 副标题 / 加载骨架无障碍标签
 * - tabs（A-75）：设置组统一 Tab 文案（官方仅覆盖 account/security，
 *   organizations/preferences/api-keys 为业务段，官方无对应 localization key）
 * - preferences（U04）：界面语言 / 时区卡片 + 语言写入失败提示（A-29）
 * - recentLogins（A-70）：最近登录卡片标题 / 空态 / 失败态 / 字段回退
 *
 * 字典 key：`settings`（全局唯一，见 i18n 字典注册表）。
 * 消费方式：客户端组件通过 `useIntlayer("settings")` 读取字段；
 * Server Component（布局 / 最近登录 / 加载骨架）通过
 * `getIntlayer("settings", locale)` 读取。
 * 官方组件文案（account/security 表单、会话、绑定账号）不走本字典，
 * 由 `src/lib/auth/localization.ts` 的 better-auth-ui `localization` 提供。
 *
 * 结构：三语按行并列（`LOCALE_ROWS`），避免同一组 key 在三个 locale 对象里
 * 重复声明——qlty `similar-code` 判定的是结构重复，而这里只有一份 key 清单。
 */
type LocaleRow = readonly [key: string, zhCN: string, zhHK: string, en: string];

/** 三语并列的字典条目（单一真源） */
const LOCALE_ROWS: readonly LocaleRow[] = [
  ["title", "个人设置", "個人設定", "Settings"],
  [
    "subtitle",
    "管理您的个人资料、安全与偏好",
    "管理您的個人資料、安全與偏好",
    "Manage your profile, security and preferences",
  ],
  ["loadingLabel", "加载中", "載入中", "Loading"],
  ["tabAccount", "账户", "帳戶", "Account"],
  ["tabSecurity", "安全", "安全", "Security"],
  ["tabOrganizations", "组织", "組織", "Organizations"],
  ["tabPreferences", "偏好设置", "偏好設定", "Preferences"],
  ["tabApiKeys", "API 密钥", "API 金鑰", "API Keys"],
  ["tabOauthClients", "OAuth 客户端", "OAuth 用戶端", "OAuth Clients"],
  ["tabPhone", "手机号", "手機號", "Phone"],
  ["prefLanguageTitle", "界面语言", "介面語言", "Interface Language"],
  [
    "prefLanguageDesc",
    "切换后全站文案即时更新",
    "切換後全站文案即時更新",
    "All page text updates instantly when you switch",
  ],
  ["prefLanguageLabel", "语言", "語言", "Language"],
  ["prefLanguagePlaceholder", "选择语言", "選擇語言", "Select language"],
  [
    "prefLocaleSaveFailed",
    "语言偏好保存失败，已恢复为原来的语言",
    "語言偏好儲存失敗，已回復為原本語言",
    "Could not save your language preference — reverted to the previous language",
  ],
  [
    "prefTimezoneSaveFailed",
    "时区偏好保存失败，请重试",
    "時區偏好儲存失敗，請重試",
    "Could not save your timezone — please try again",
  ],
  ["prefTimezoneTitle", "时区", "時區", "Timezone"],
  [
    "prefTimezoneDesc",
    "影响日期与时间的显示格式",
    "影響日期與時間的顯示格式",
    "Affects how dates and times are displayed",
  ],
  ["prefTimezoneLabel", "时区", "時區", "Timezone"],
  ["prefTimezonePlaceholder", "选择时区", "選擇時區", "Select timezone"],
  ["recentLoginsTitle", "最近登录", "最近登入", "Recent sign-ins"],
  ["recentLoginsEmpty", "暂无登录记录", "暫無登入記錄", "No sign-in history yet"],
  [
    "recentLoginsFailed",
    "登录记录暂时无法加载",
    "登入記錄暫時無法載入",
    "Sign-in history is unavailable right now",
  ],
  ["recentLoginsUnknownDevice", "未知设备", "未知裝置", "Unknown device"],
  ["recentLoginsResultSuccess", "登录成功", "登入成功", "Signed in"],
  ["recentLoginsResultFailed", "登录失败", "登入失敗", "Failed sign-in"],
];

/**
 * 按 locale 列组装字典内容。
 *
 * @param offset - 0=zh-CN / 1=zh-HK / 2=en
 * @returns 该 locale 的 key → 文案映射
 */
function buildLocale(offset: 0 | 1 | 2): Record<string, string> {
  return Object.fromEntries(LOCALE_ROWS.map(([key, ...values]) => [key, values[offset]]));
}

const content = {
  key: "settings",
  content: t({
    "zh-CN": buildLocale(0),
    "zh-HK": buildLocale(1),
    en: buildLocale(2),
  }),
} satisfies Dictionary;

export default content;
