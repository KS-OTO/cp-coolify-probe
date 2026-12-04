import type { Metadata } from "next";
import Link from "next/link";

import { getIntlayer, getLocalizedUrl } from "intlayer";
import { Megaphone } from "lucide-react";

import PublicLayout from "@/components/layout/PublicLayout";
import EmptyState from "@/components/semantic/EmptyState";
import { Badge } from "@/components/ui/badge";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination";
import { listPublicAnnouncements } from "@/data/content";
import { getCachedSession } from "@/lib/auth/cached-session";
import { getUserRole } from "@/lib/auth/session-user";
import { DEFAULT_LOCALE, isValidLocale } from "@/lib/i18n/locales";

const PAGE_SIZE = 20;

/**
 * 公开公告列表页 metadata（SSR + SEO）。
 *
 * @param props - 页面属性
 * @param props.params - 路由参数（locale）
 * @returns Metadata
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const safeLocale = isValidLocale(locale) ? locale : DEFAULT_LOCALE;
  const content = getIntlayer("announcements", safeLocale);
  return {
    title: content.title,
    description: content.description,
  };
}

/** 格式化时间（服务端 Intl，与 useAppFormatter 同底层） */
function formatDate(date: Date, locale: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(date);
}

/**
 * 公开公告列表页（SSR，web 渠道 + 会话角色服务端过滤）。
 *
 * 用户故事：US-12（浏览公告列表）。
 *
 * - 不含正文摘要（设计裁决：避免截断切标签）
 * - 分页 page/pageSize（默认 20）
 */
export default async function AnnouncementsPage({
  searchParams,
  params,
}: {
  searchParams: Promise<{ page?: string }>;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const safeLocale = isValidLocale(locale) ? locale : DEFAULT_LOCALE;
  const { page: pageParam } = await searchParams;
  // 只接受正整数页码；非整数/越界一律钳制（OCR medium：page=999 空列表 + 分页失真）
  const rawPage = Number(pageParam);
  const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;

  const session = await getCachedSession();
  const roles = session?.user
    ? [getUserRole(session.user)].filter((r): r is string => Boolean(r))
    : null;
  // oxlint-disable-next-line react/purity -- 服务端组件：按请求时间过滤可见公告
  let result = await listPublicAnnouncements("web", roles, new Date(), page, PAGE_SIZE);
  const totalPages = Math.max(1, Math.ceil(result.total / PAGE_SIZE));
  // 页码上限钳制：page > totalPages 时重查末页，避免空列表（OCR medium）
  const clampedPage = Math.min(page, totalPages);
  if (clampedPage !== page) {
    // oxlint-disable-next-line react/purity -- 服务端组件：按请求时间过滤可见公告
    result = await listPublicAnnouncements("web", roles, new Date(), clampedPage, PAGE_SIZE);
  }
  const content = getIntlayer("announcements", safeLocale);

  return (
    <PublicLayout>
      <div className="mx-auto w-full max-w-3xl px-4 py-10">
        <div className="mb-6 flex items-center gap-2">
          <Megaphone className="size-5 text-primary" aria-hidden="true" />
          <h1 className="text-2xl font-semibold">{content.title}</h1>
        </div>

        {result.items.length === 0 ? (
          <EmptyState type="empty" fullscreen={false} description={content.empty} />
        ) : (
          <div className="flex flex-col gap-3">
            {result.items.map((announcement) => (
              <Card key={announcement.id}>
                <CardHeader>
                  <div className="flex items-center gap-2">
                    {announcement.isPinned && (
                      <Badge variant="secondary" className="font-normal">
                        {content.pinned}
                      </Badge>
                    )}
                    <Badge variant="outline" className="font-normal">
                      {announcement.contentType === "alert"
                        ? content["type.alert"]
                        : content["type.rich"]}
                    </Badge>
                    <CardTitle className="text-base">
                      <Link
                        href={getLocalizedUrl(`/announcements/${announcement.id}`, safeLocale)}
                        className="hover:underline"
                      >
                        {announcement.title}
                      </Link>
                    </CardTitle>
                  </div>
                  <CardDescription>
                    {formatDate(new Date(announcement.createdAt), safeLocale)}
                  </CardDescription>
                </CardHeader>
              </Card>
            ))}
          </div>
        )}

        {totalPages > 1 && (
          <Pagination className="mt-6">
            <PaginationContent>
              <PaginationItem>
                <PaginationPrevious
                  href={
                    clampedPage > 1
                      ? getLocalizedUrl(
                          clampedPage > 2
                            ? `/announcements?page=${clampedPage - 1}`
                            : "/announcements",
                          safeLocale,
                        )
                      : undefined
                  }
                  aria-disabled={clampedPage <= 1}
                  className={clampedPage <= 1 ? "pointer-events-none" : undefined}
                />
              </PaginationItem>
              <PaginationItem>
                <span className="px-2 text-sm text-muted-foreground">
                  {clampedPage} / {totalPages}
                </span>
              </PaginationItem>
              <PaginationItem>
                <PaginationNext
                  href={
                    clampedPage < totalPages
                      ? getLocalizedUrl(`/announcements?page=${clampedPage + 1}`, safeLocale)
                      : undefined
                  }
                  aria-disabled={clampedPage >= totalPages}
                  className={clampedPage >= totalPages ? "pointer-events-none" : undefined}
                />
              </PaginationItem>
            </PaginationContent>
          </Pagination>
        )}
      </div>
    </PublicLayout>
  );
}
