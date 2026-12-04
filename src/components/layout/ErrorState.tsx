import type { ReactNode } from "react";

import { Construction, SearchX, ServerCrash, ShieldX, TriangleAlert } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { jsonObject } from "@/lib/json";
import { displayText } from "@/lib/text";

/** 状态码 → 语义图标（错误页族统一视觉锚点：404 探索 / 403 边界 / 500 崩溃 / 503 施工） */
const STATUS_ICONS: Record<string, typeof SearchX> = {
  "404": SearchX,
  "403": ShieldX,
  "500": ServerCrash,
  "503": Construction,
};

/** 错误页字典字段（Intlayer 节点或 primitive string 均可） */
export interface ErrorStateContent {
  statusLabel: string;
  title: string;
  description: string;
  supportHint?: string;
}

/** Intlayer 节点 → primitive string（节点含 .value；string 直通） */
function toText(node: unknown): string {
  if (typeof node === "string") return node;
  return displayText(jsonObject(node)?.value ?? "");
}
/**
 * 共享错误页状态族（404/403/500/维护页统一骨架，2026-08 体验审查重构）。
 *
 * shadcn Empty 构图：状态 Badge + 语义图标容器（rounded-2xl，随 tone 着色）
 * + 超大渐变状态码 + 标题/说明 + 操作区（children）+ 可选支持提示；背景
 * 网格与圆斑装饰纯 CSS（.error-grid + primary 圆斑）。可访问性：唯一 h1
 * （调用方提供 id）；图标/状态码/网格 aria-hidden；操作按钮由调用方用
 * `Button asChild + Link` 组织（避免 `<a><button>` 嵌套交互元素）。
 *
 * @param props - 组件属性
 * @param props.content - 错误字典内容（statusLabel/title/description/supportHint）
 * @param props.statusText - 装饰大状态码（如 "404"/"403"/"500"）
 * @param props.tone - 视觉语气：default（404/403/维护）| destructive（500）
 * @param props.titleId - h1 id（main aria-labelledby 引用）
 * @param props.children - 操作区（按钮组，EmptyContent 内）
 * @returns 错误状态内容区 JSX
 */
export function ErrorState({
  content,
  statusText,
  tone = "default",
  titleId,
  children,
}: {
  content: ErrorStateContent;
  statusText: string;
  tone?: "default" | "destructive";
  titleId: string;
  children?: ReactNode;
}) {
  const isDestructive = tone === "destructive";
  const StatusIcon = STATUS_ICONS[statusText] ?? TriangleAlert;
  const statusLabel = toText(content.statusLabel);
  const title = toText(content.title);
  const description = toText(content.description);
  const supportHint = content.supportHint !== undefined ? toText(content.supportHint) : "";

  return (
    <div className="relative isolate flex w-full overflow-hidden px-4 py-12 sm:px-6 sm:py-20">
      {/* 背景装饰：网格（纯 CSS，暗黑模式语义 token 自动适配） */}
      <div className="error-grid absolute inset-0" aria-hidden="true" />

      <div className="error-enter relative z-10 mx-auto w-full max-w-2xl">
        <Empty className="gap-6 border-0 p-0 md:p-0">
          <Badge variant={isDestructive ? "destructive" : "outline"}>{statusLabel}</Badge>

          {/* 语义图标（装饰性，aria-hidden；色彩随 tone：默认 primary / destructive 红） */}
          <div
            aria-hidden="true"
            className={`mx-auto flex size-16 items-center justify-center rounded-2xl ring-1 ring-inset ${
              isDestructive
                ? "bg-destructive/10 ring-destructive/15"
                : "bg-primary/10 ring-primary/15"
            }`}
          >
            <StatusIcon
              className={isDestructive ? "size-8 text-destructive" : "size-8 text-primary"}
            />
          </div>

          {/* 超大状态码（装饰性，aria-hidden 避免读屏重复播报；实色保证可读性） */}
          <p
            aria-hidden="true"
            className="select-none text-7xl font-black leading-none tracking-tighter text-foreground/10 sm:text-9xl lg:text-[10rem]"
          >
            {statusText}
          </p>

          <EmptyHeader>
            <EmptyTitle>
              <h1
                id={titleId}
                className="text-balance text-2xl font-semibold tracking-tight sm:text-3xl"
              >
                {title}
              </h1>
            </EmptyTitle>
            <EmptyDescription className="max-w-xl text-pretty text-sm leading-6 text-muted-foreground sm:text-base">
              {description}
            </EmptyDescription>
          </EmptyHeader>

          {children ? <EmptyContent>{children}</EmptyContent> : null}

          {supportHint ? (
            <p className="max-w-xl text-pretty text-xs text-muted-foreground">{supportHint}</p>
          ) : null}
        </Empty>
      </div>
    </div>
  );
}
