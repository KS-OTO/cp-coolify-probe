"use client";

import { cn } from "cn";
import type { LucideIcon } from "lucide-react";
import { Frown, Lock, SearchX, TriangleAlert } from "lucide-react";
import { useIntlayer } from "next-intlayer";

import { jsonObject } from "@/lib/json";
import { displayText } from "@/lib/text";

/**
 * 空状态类型枚举。
 *
 * - `empty`: 无数据
 * - `no-result`: 无搜索结果
 * - `forbidden`: 无权限
 * - `error`: 加载失败
 */
export type EmptyType = "empty" | "no-result" | "forbidden" | "error";

/**
 * EmptyState 字典文案覆盖。
 *
 * 以类型为 key 覆盖对应默认标题/描述；优先级低于 `title` / `description` prop，
 * 高于 semantic 字典默认值。
 */
export interface EmptyStateTexts {
  /** 按类型覆盖默认标题 */
  title?: Partial<Record<EmptyType, string>>;
  /** 按类型覆盖默认描述 */
  description?: Partial<Record<EmptyType, string>>;
}

/**
 * EmptyState 组件属性。
 */
export interface EmptyStateProps {
  /** 空状态类型，决定图标和默认文案 */
  type: EmptyType;
  /** 自定义标题，为空时使用默认映射标题 */
  title?: string;
  /** 自定义描述，为空时使用默认映射描述 */
  description?: string;
  /** 操作按钮区域 */
  action?: React.ReactNode;
  /** 是否全屏居中（大尺寸展示），默认 true；false 时使用紧凑模式 */
  fullscreen?: boolean;
  /** 字典文案覆盖（semantic 命名空间） */
  texts?: EmptyStateTexts;
}

/** 各类型的图标与默认文案字典 key 映射 */
const EMPTY_CONFIG: Record<
  EmptyType,
  { icon: LucideIcon; titleKey: string; descriptionKey: string }
> = {
  empty: {
    icon: Frown,
    titleKey: "semantic.emptyTitle",
    descriptionKey: "semantic.emptyDescription",
  },
  "no-result": {
    icon: SearchX,
    titleKey: "semantic.noResultTitle",
    descriptionKey: "semantic.noResultDescription",
  },
  forbidden: {
    icon: Lock,
    titleKey: "semantic.forbiddenTitle",
    descriptionKey: "semantic.forbiddenDescription",
  },
  error: {
    icon: TriangleAlert,
    titleKey: "semantic.errorTitle",
    descriptionKey: "semantic.errorDescription",
  },
};

/** 解析最终文案：prop > texts 覆盖 > 字典默认值 */
function resolveEmptyText(
  override: string | undefined,
  typeTexts: string | undefined,
  layoutText: string | undefined,
): string {
  return override ?? typeTexts ?? layoutText ?? "";
}

/**
 * 通用空状态组件（shadcn 体系）。
 *
 * 按场景（empty / no-result / forbidden / error）展示不同的图标、标题、描述和操作按钮。
 * 默认文案来自 semantic 字典；可用 `title` / `description` prop 或 `texts` 覆盖。
 * 支持两种渲染模式：
 * - **全屏模式**（默认）：居中大尺寸展示
 * - **内嵌模式**（fullscreen=false）：紧凑展示
 *
 * @param props - 组件属性
 * @returns 空状态展示元素
 *
 * @example
 * ```tsx
 * // 无数据全屏展示
 * <EmptyState type="empty" />
 *
 * // 带操作按钮的错误状态
 * <EmptyState
 *   type="error"
 *   title="加载用户列表失败"
 *   action={<Button onClick={retry}>重试</Button>}
 * />
 *
 * // 字典文案覆盖（texts）
 * <EmptyState type="empty" texts={{ title: { empty: "暂无组织" } }} />
 * ```
 */
export default function EmptyState({
  type,
  title,
  description,
  action,
  fullscreen = true,
  texts,
}: EmptyStateProps) {
  const layout = useIntlayer("semantic");
  const config = EMPTY_CONFIG[type] ?? EMPTY_CONFIG.empty;
  const Icon = config.icon;

  const finalTitle = resolveEmptyText(
    title,
    texts?.title?.[type],
    displayText(jsonObject(layout)?.[config.titleKey]),
  );
  const finalDescription = resolveEmptyText(
    description,
    texts?.description?.[type],
    displayText(jsonObject(layout)?.[config.descriptionKey]),
  );

  if (fullscreen) {
    return (
      <div className="flex min-h-[320px] w-full flex-col items-center justify-center gap-4 rounded-lg border border-dashed p-8 text-center">
        <div className="flex size-14 items-center justify-center rounded-full bg-muted">
          <Icon className="size-7 text-muted-foreground" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <p className="text-base font-medium text-foreground">{finalTitle}</p>
          <p className="text-sm text-muted-foreground">{finalDescription}</p>
        </div>
        {action ? <div className="mt-2">{action}</div> : null}
      </div>
    );
  }

  return (
    <div className={cn("flex w-full flex-col items-center justify-center gap-2 p-8 text-center")}>
      <Icon className="size-8 text-muted-foreground" aria-hidden="true" />
      <p className="text-sm font-medium text-foreground">{finalTitle}</p>
      <p className="text-xs text-muted-foreground">{finalDescription}</p>
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}
