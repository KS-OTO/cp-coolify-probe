import { Fragment } from "react";

import { parse as parseUserAgent } from "bowser";
import { getIntlayer } from "intlayer";
import { Monitor, Smartphone } from "lucide-react";
import { getLocale } from "next-intlayer/server";

import { Card, CardContent } from "@/components/ui/card";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemSeparator,
  ItemTitle,
} from "@/components/ui/item";
import { listLoginLogs, type LoginLogDTO } from "@/data/audit-logs";
import { getCachedSession } from "@/lib/auth/cached-session";
import { DEFAULT_LOCALE, isValidLocale, type AppLocale } from "@/lib/i18n/locales";
import { formatDate } from "@/lib/utils/format";

/** 最近登录展示条数（自助视图只取首页，不提供分页） */
const RECENT_LOGIN_LIMIT = 10;

/** 单行渲染消费的字典字段（settings 字典子集，具名契约避免耦合 getIntlayer 返回类型） */
type RecentLoginTexts = {
  recentLoginsUnknownDevice: string;
  recentLoginsResultSuccess: string;
  recentLoginsResultFailed: string;
};

/**
 * 读取并校验会话用户的 IANA 时区（缺失/非法 → undefined，走运行环境默认）。
 *
 * @remarks `users.timezone` 由偏好页写入，但 `user.update` 不校验 IANA 合法性，
 * 非法值会让 `Intl.DateTimeFormat` 抛 RangeError——这里一次性校验，避免一条脏
 * 数据打挂整张安全设置卡片。
 *
 * @param user - better-auth 会话用户（服务端类型未必推断 additionalFields）
 * @returns Intl 规范化后的合法 IANA 时区名；缺失/非法时 undefined
 */
function resolveUserTimeZone(user: unknown): string | undefined {
  if (!user || typeof user !== "object" || !("timezone" in user)) return undefined;
  // `in` 收窄后 user.timezone 为 unknown，仍须 typeof 校验后才使用
  const value = user.timezone;
  if (typeof value !== "string" || value.length === 0) return undefined;
  try {
    // 构造即校验：Intl 对非法 IANA 名抛 RangeError；返回规范化后的时区名
    const probe = new Intl.DateTimeFormat("en-US", { timeZone: value });
    return probe.resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

/** 设备摘要（浏览器 · 操作系统）与图标形态 */
type DeviceInfo = { summary: string; isMobile: boolean };

/**
 * 从登录记录的 userAgent 推导设备摘要（与活跃会话卡片同源解析：bowser）。
 *
 * @param userAgent - 原始 User-Agent（可空）
 * @param unknownLabel - 完全缺失时的字典文案
 * @returns 设备摘要与是否移动端形态
 */
function describeDevice(userAgent: string | null, unknownLabel: string): DeviceInfo {
  const raw = userAgent?.trim() ?? "";
  if (raw.length === 0) return { summary: unknownLabel, isMobile: false };
  const parsed = parseUserAgent(raw);
  const parts = [parsed?.browser?.name, parsed?.os?.name].filter(
    (part): part is string => typeof part === "string" && part.length > 0,
  );
  const platformType = parsed?.platform?.type;
  return {
    summary: parts.length > 0 ? parts.join(" · ") : raw,
    isMobile: platformType === "mobile" || platformType === "tablet",
  };
}

/**
 * 渲染单条最近登录记录。
 *
 * @param log - 登录日志行
 * @param texts - settings 字典中本视图消费的字段
 * @param locale - 已校验的应用语言
 * @param timeZone - 用户 IANA 时区（非法/缺失为 undefined）
 * @returns 列表项 JSX
 */
function renderLoginRow(
  log: LoginLogDTO,
  texts: RecentLoginTexts,
  locale: AppLocale,
  timeZone: string | undefined,
) {
  const device = describeDevice(log.userAgent, texts.recentLoginsUnknownDevice);
  const resultLabel =
    log.result === "success" ? texts.recentLoginsResultSuccess : texts.recentLoginsResultFailed;
  const time = formatDate(new Date(log.createdAt), "datetime", {
    locale,
    ...(timeZone === undefined ? {} : { timeZone }),
  });
  const Icon = device.isMobile ? Smartphone : Monitor;

  return (
    <Item>
      <ItemMedia>
        <Icon className="size-5 text-muted-foreground" aria-hidden="true" />
      </ItemMedia>
      <ItemContent>
        <ItemTitle className="text-sm">{device.summary}</ItemTitle>
        <ItemDescription className="text-xs">
          {time} · {log.ip ?? "-"} · {resultLabel}
        </ItemDescription>
      </ItemContent>
    </Item>
  );
}

/**
 * 最近登录自助视图（A-70）。
 *
 * Server Component，**不接收任何 props**——这是越权防线：userId 只能来自
 * `getCachedSession()`（请求级会话缓存），调用方无法指定他人 id，
 * 也就不可能借路由参数读到别人的登录记录。
 *
 * @remarks 渲染位置取舍：本卡片归属「安全」段，但没有放进
 * `security-settings.tsx`——该组件是 `"use client"`，Next 不允许把 Server
 * Component 作为客户端组件的 JSX child 传入，因此由路由层
 * `[locale]/dashboard/settings/[path]/page.tsx` 在 `path === "security"` 时
 * 渲染在 `<Settings path>` 之后（活跃会话卡片下方）。
 *
 * 文案：Server 侧经 `getIntlayer("settings", locale)` 读取；时间格式化走项目既有
 * `@/lib/utils/format` 通道（`useAppFormatter` 是客户端 hook，不可用）。
 *
 * @returns 最近登录卡片 JSX；未登录返回 null
 */
export async function RecentLogins() {
  const session = await getCachedSession();
  if (!session) return null;

  const rawLocale = await getLocale();
  const locale = isValidLocale(rawLocale) ? rawLocale : DEFAULT_LOCALE;
  const texts = getIntlayer("settings", locale);
  const timeZone = resolveUserTimeZone(session.user);

  let logs: LoginLogDTO[] = [];
  let failed = false;
  try {
    const result = await listLoginLogs({
      page: 1,
      pageSize: RECENT_LOGIN_LIMIT,
      userId: session.user.id,
    });
    logs = result.items;
  } catch {
    // 审计库不可用时降级为失败态文案，不打挂整张安全设置页
    failed = true;
  }

  return (
    <div>
      <h2 className="text-sm font-semibold mb-3">{texts.recentLoginsTitle}</h2>

      <Card className="gap-0 p-0">
        <CardContent className="p-0">
          {failed ? (
            <p className="p-4 text-destructive text-sm">{texts.recentLoginsFailed}</p>
          ) : logs.length === 0 ? (
            <p className="p-4 text-muted-foreground text-sm">{texts.recentLoginsEmpty}</p>
          ) : (
            <ItemGroup className="gap-0!">
              {logs.map((log, index) => (
                <Fragment key={log.id}>
                  {index > 0 && <ItemSeparator className="my-0!" />}
                  {renderLoginRow(log, texts, locale, timeZone)}
                </Fragment>
              ))}
            </ItemGroup>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
