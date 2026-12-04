import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";

import { getIntlayer, getLocalizedUrl } from "intlayer";
import { ArrowLeft, Megaphone } from "lucide-react";

import { AlertNotice } from "@/components/content/alert-notice";
import { RichTextViewer } from "@/components/content/rich-text-viewer";
import PublicLayout from "@/components/layout/PublicLayout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getPublicAnnouncement } from "@/data/content";

// 前端审查 P2：generateMetadata 与 Page 各自查询——用 React cache()
// 去重（同请求内复用，省一次跨洋 RTT）
const loadAnnouncement = cache(async (id: string, roles: string[] | null) =>
  getPublicAnnouncement(id, "web", roles, new Date()),
);
import { getCachedSession } from "@/lib/auth/cached-session";
import { getUserRole } from "@/lib/auth/session-user";
import { DEFAULT_LOCALE, isValidLocale } from "@/lib/i18n/locales";
import { sanitizeRichHtml } from "@/lib/sanitize";

/**
 * 中等日期格式器缓存（react-doctor js-hoist-intl）：按原始 locale 字符串缓存，
 * 与直接 new Intl.DateTimeFormat(locale, { dateStyle: "medium" }) 输出完全一致。
 */
const mediumDateFormatters = new Map<string, Intl.DateTimeFormat>();

function getMediumDateFormatter(locale: string): Intl.DateTimeFormat {
  let formatter = mediumDateFormatters.get(locale);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
    mediumDateFormatters.set(locale, formatter);
  }
  return formatter;
}

/**
 * 公开公告详情页 metadata（SSR + SEO，标题 = 公告标题）。
 *
 * @param props - 页面属性
 * @param props.params - 路由参数（locale + id）
 * @returns Metadata
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}): Promise<Metadata> {
  const { locale, id } = await params;
  const safeLocale = isValidLocale(locale) ? locale : DEFAULT_LOCALE;
  const session = await getCachedSession();
  const roles = session?.user
    ? [getUserRole(session.user)].filter((r): r is string => Boolean(r))
    : null;
  const announcement = await loadAnnouncement(id, roles);
  if (!announcement) return { title: "Announcement" };
  const content = getIntlayer("announcements", safeLocale);
  return {
    title: `${announcement.title} - ${content.title}`,
    description: content.description,
  };
}

/**
 * 公开公告详情页（SSR，web 渠道 + 会话角色服务端过滤）。
 *
 * 用户故事：US-12（阅读公告详情，alert/富文本双形态）。
 *
 * - 不存在或非展示中 → 404（不泄露草稿）
 * - rich 正文渲染前服务端再净化（双保险，§6.4）
 */
export default async function AnnouncementDetailPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  const safeLocale = isValidLocale(locale) ? locale : DEFAULT_LOCALE;
  const session = await getCachedSession();
  const roles = session?.user
    ? [getUserRole(session.user)].filter((r): r is string => Boolean(r))
    : null;

  const announcement = await loadAnnouncement(id, roles);
  if (!announcement) notFound();

  const content = getIntlayer("announcements", safeLocale);

  return (
    <PublicLayout>
      <div className="mx-auto w-full max-w-3xl px-4 py-10">
        <Link href={getLocalizedUrl("/announcements", safeLocale)}>
          <Button variant="ghost" size="sm" className="mb-4 -ml-2">
            <ArrowLeft className="size-4" aria-hidden="true" />
            {content.back}
          </Button>
        </Link>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Megaphone className="size-5 text-primary" aria-hidden="true" />
              <CardTitle>{announcement.title}</CardTitle>
            </div>
            <p className="text-xs text-muted-foreground">
              {content.publishedAt.replace(
                "{date}",
                getMediumDateFormatter(safeLocale).format(new Date(announcement.createdAt)),
              )}
            </p>
          </CardHeader>
          {/* overflow-hidden（#132）：rich 内容溢出的容器级兜底 */}
          <CardContent className="overflow-hidden">
            {announcement.contentType === "alert" ? (
              <AlertNotice
                title={announcement.title}
                content={announcement.content}
                variant={announcement.alertVariant ?? "info"}
              />
            ) : (
              <RichTextViewer content={sanitizeRichHtml(announcement.content)} />
            )}
          </CardContent>
        </Card>
      </div>
    </PublicLayout>
  );
}
