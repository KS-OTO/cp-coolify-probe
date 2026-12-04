"use client";

import { useAuth, useSession, useUpdateUser } from "@better-auth-ui/react";
import { useIntlayer, useLocale } from "next-intlayer";
import { toast } from "sonner";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { contractInput } from "@/lib/contract/input";
import { jsonObject } from "@/lib/json";

/** settings 字典类型（偏好页消费的字段） */
type SettingsContent = ReturnType<typeof useIntlayer<"settings">>;

/** layout 字典类型（语言自名键） */
type LayoutContent = ReturnType<typeof useIntlayer<"layout">>;

/**
 * 语言自名静态映射（A-77：与 `src/components/layout/LanguageSwitcher.tsx` 同源）。
 *
 * @remarks 不使用 intlayer 的 locale 显示名 API：其底层 `Intl.DisplayNames` 依赖
 * 运行时 ICU 数据，Bun SSR 与 Chromium 返回不同名称（如「中文（中國香港特別行政區）」
 * vs「中文（香港特別行政區）」），在 `"use client"` 首帧触发 hydration mismatch。
 * 键归属 `layout` 字典（非本流所有，只读消费）。
 */
const LOCALE_NAME_KEYS: Record<string, "language.zhCN" | "language.zhHK" | "language.en"> = {
  "zh-CN": "language.zhCN",
  "zh-HK": "language.zhHK",
  en: "language.en",
};

/**
 * 常用 IANA 时区（U7 多角色审查：MVP 假控件→真实写入；只列常用子集，
 * 名称语言中立不翻译；默认 Asia/Shanghai 与用户表 timezone 列默认一致）
 */
const TIMEZONE_OPTIONS = [
  "Asia/Shanghai",
  "Asia/Hong_Kong",
  "Asia/Tokyo",
  "Asia/Singapore",
  "Asia/Kolkata",
  "Europe/London",
  "Europe/Paris",
  "Europe/Berlin",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Sao_Paulo",
  "Australia/Sydney",
  "Pacific/Auckland",
  "UTC",
] as const;

/** 会话 user 上的业务附加字段（客户端类型不含 server additionalFields，按需声明） */
type PreferenceUserFields = {
  timezone?: string | null;
  locale?: string | null;
};

/** 会话 user → 业务附加字段（非字符串一律视为 null，读路径不抛错）。 */
function toPreferenceUserFields(value: unknown): PreferenceUserFields | undefined {
  const user = jsonObject(value);
  if (!user) return undefined;
  return {
    timezone: typeof user.timezone === "string" ? user.timezone : null,
    locale: typeof user.locale === "string" ? user.locale : null,
  };
}

/** 语言卡片 props */
type LanguageCardProps = {
  content: SettingsContent;
  layout: LayoutContent;
  currentLocale: string;
  availableLocales: readonly string[];
  localePending: boolean;
  onLocaleChange: (value: string) => void;
};

/** 时区卡片 props */
type TimezoneCardProps = {
  content: SettingsContent;
  currentTimezone: string;
  timezonePending: boolean;
  onTimezoneChange: (value: string) => void;
};

/**
 * 语言自名：`layout` 字典静态映射，未命中键回退 locale 码本身。
 *
 * @param layout - layout 字典
 * @param loc - locale 码
 * @returns 目标语言自己的名字（不随界面语言变化）
 */
function localeDisplayName(layout: LayoutContent, loc: string): string {
  const key = LOCALE_NAME_KEYS[loc];
  return key ? (layout[key] ?? loc) : loc;
}

/**
 * 界面语言卡片（A-77 静态自名 + A-29 写入 `users.locale`）。
 *
 * @param props - 卡片属性
 * @returns 语言卡片 JSX
 */
function renderLanguageCard({
  content,
  layout,
  currentLocale,
  availableLocales,
  localePending,
  onLocaleChange,
}: LanguageCardProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{content.prefLanguageTitle}</CardTitle>
        <CardDescription>{content.prefLanguageDesc}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Label htmlFor="pref-locale">{content.prefLanguageLabel}</Label>
        <Select value={currentLocale} onValueChange={onLocaleChange} disabled={localePending}>
          <SelectTrigger id="pref-locale" className="w-full sm:w-64">
            <SelectValue placeholder={content.prefLanguagePlaceholder} />
          </SelectTrigger>
          <SelectContent>
            {availableLocales.map((loc) => (
              <SelectItem key={loc} value={loc}>
                {localeDisplayName(layout, loc)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </CardContent>
    </Card>
  );
}

/**
 * 时区卡片（真实写入 users.timezone，经 useUpdateUser 官方通道）。
 *
 * @param props - 卡片属性
 * @returns 时区卡片 JSX
 */
function renderTimezoneCard({
  content,
  currentTimezone,
  timezonePending,
  onTimezoneChange,
}: TimezoneCardProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{content.prefTimezoneTitle}</CardTitle>
        <CardDescription>{content.prefTimezoneDesc}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Label htmlFor="pref-timezone">{content.prefTimezoneLabel}</Label>
        {/* U7 多角色审查：假控件（disabled）→ 真实写入 users.timezone；
            useUpdateUser 官方通道（user.update.before 校验 + 审计统一） */}
        <Select value={currentTimezone} onValueChange={onTimezoneChange} disabled={timezonePending}>
          <SelectTrigger id="pref-timezone" className="w-full sm:w-64">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TIMEZONE_OPTIONS.map((tz) => (
              <SelectItem key={tz} value={tz}>
                {tz}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </CardContent>
    </Card>
  );
}

/**
 * U04 偏好设置视图（A-75 起为 `/dashboard/settings/preferences` 段的渲染体）。
 *
 * - 语言切换（三语，与 intlayer 联动）；A-29：切换成功后经官方 `useUpdateUser`
 *   写入 `users.locale`，与时区同一通道（`user.update.before` 校验 + 审计统一生效）
 * - 时区选择（IANA 子集，写入 `users.timezone`）
 * - 主题：不在此页提供（官方 better-auth-ui theme 插件入口收敛在用户按钮
 *   菜单 + 账户设置 Appearance 卡片，避免重复入口——2026-08 体验审查）
 *
 * @returns 偏好设置 JSX
 */
export function PreferencesSettings() {
  const content = useIntlayer("settings");
  const layout = useIntlayer("layout");
  const { locale, availableLocales, setLocale } = useLocale();
  const { authClient } = useAuth();
  const { data: session } = useSession(authClient);

  // 两个独立 mutation：时区（fire-and-forget mutate）与语言（mutateAsync——
  // 需要 await 结果以便失败时回滚 setLocale）
  const { mutateAsync: updateUser, isPending: timezonePending } = useUpdateUser(authClient);
  const { mutateAsync: updateUserLocale, isPending: localePending } = useUpdateUser(authClient);

  const userFields = toPreferenceUserFields(session?.user);
  const currentTimezone = userFields?.timezone ?? "Asia/Shanghai";

  /** 时区切换：写入 `users.timezone`，失败提示（受控值取自会话，无需回滚视图）。 */
  const handleTimezoneChange = async (value: string) => {
    if (value === currentTimezone) return;
    try {
      await updateUser(contractInput<Parameters<typeof updateUser>[0]>({ timezone: value }));
    } catch {
      toast.error(content.prefTimezoneSaveFailed);
    }
  };

  /**
   * 语言切换（A-29 UI 侧）：`setLocale` 切界面 + 写 `users.locale`。
   *
   * 三态：目标与当前界面语言相同 → 无操作；会话 `locale` 已是目标值 → 仅切界面
   * 不重复写库；写入失败 → 回滚 `setLocale` 到原值并 toast 字典文案。
   * 未登录（无会话）时只切界面语言，不写库也不报错。
   *
   * @param value - 目标 locale（`availableLocales` 成员）
   */
  const handleLocaleChange = async (value: string) => {
    if (value === locale) return;
    const previousLocale = locale;
    setLocale(value);
    if (!session) return;
    if (userFields?.locale === value) return;
    try {
      await updateUserLocale(
        contractInput<Parameters<typeof updateUserLocale>[0]>({ locale: value }),
      );
    } catch {
      setLocale(previousLocale);
      toast.error(content.prefLocaleSaveFailed);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      {renderLanguageCard({
        content,
        layout,
        currentLocale: locale,
        availableLocales,
        localePending,
        onLocaleChange: (value) => void handleLocaleChange(value),
      })}
      {renderTimezoneCard({
        content,
        currentTimezone,
        timezonePending,
        onTimezoneChange: (value) => void handleTimezoneChange(value),
      })}
    </div>
  );
}
