"use client";
import Link from "next/link";
import { useEffect, useState } from "react";

import { getLocalizedUrl } from "intlayer";
import { Megaphone, X } from "lucide-react";
import { useIntlayer, useLocale } from "next-intlayer";

import { announcementDetailPath } from "@/lib/content/announcement-paths";

/** 公告条数据（最新展示中公告，置顶优先） */
export interface BarAnnouncement {
  id: string;
  title: string;
}

/**
 * 顶部公告条（公开站点 + 用户前台共用）。
 *
 * 用户故事：US-11/13（公告条展示与关闭）。
 *
 * - 展示最新一条展示中公告；点击跳公开公告详情
 * - 关闭后同一浏览器会话内不再出现（sessionStorage 按公告 ID 记忆）
 * - 无公告时不渲染
 */
export function AnnouncementBar({ announcement }: { announcement: BarAnnouncement | null }) {
  const { locale } = useLocale();
  const content = useIntlayer("announcement-bar");
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!announcement) return;
    // 外部系统同步（sessionStorage 展示状态，依赖动态 announcement.id）——effect 合法用途
    const key = `announcement-bar:dismissed:${announcement.id}`;
    try {
      // oxlint-disable-next-line
      setDismissed(sessionStorage.getItem(key) === "1");
    } catch {
      // sessionStorage 不可用（隐私模式）→ 每次展示
    }
  }, [announcement]);

  if (!announcement || dismissed) return null;

  const dismiss = () => {
    setDismissed(true);
    try {
      sessionStorage.setItem(`announcement-bar:dismissed:${announcement.id}`, "1");
    } catch {
      // 忽略写入失败
    }
  };

  return (
    <div className="flex items-center gap-2 border-b bg-primary/5 px-4 py-1.5 text-sm">
      <Megaphone className="size-4 shrink-0 text-primary" aria-hidden="true" />
      <Link
        href={getLocalizedUrl(announcementDetailPath(announcement.id), locale)}
        className="min-w-0 flex-1 truncate font-medium text-foreground hover:underline"
        title={announcement.title}
      >
        {announcement.title}
      </Link>
      <button
        type="button"
        onClick={dismiss}
        className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-foreground"
        aria-label={content.closeLabel ?? "关闭公告"}
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}
