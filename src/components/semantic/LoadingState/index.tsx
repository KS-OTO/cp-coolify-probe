"use client";

import type { ReactNode } from "react";

import { useIntlayer } from "next-intlayer";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

import EmptyState from "../EmptyState";

/**
 * LoadingState 字典文案覆盖（semantic 命名空间）。
 */
export interface LoadingStateTexts {
  /** 加载中文案覆盖，默认 semantic.loading */
  loading?: string;
  /** 重试按钮文案覆盖，默认 semantic.retry */
  retry?: string;
}

/**
 * LoadingState 组件属性。
 */
export interface LoadingStateProps {
  /** 是否正在加载中 */
  loading: boolean;
  /** 错误信息，非 null 时渲染错误状态 */
  error: string | null;
  /** 数据是否为空，true 时渲染空状态 */
  isEmpty: boolean;
  /** 正常内容 */
  children?: ReactNode;
  /** 空状态下的自定义操作按钮 */
  emptyAction?: ReactNode;
  /** 错误状态下的重试回调 */
  onRetry?: () => void | Promise<void>;
  /**
   * 错误态形态：`forbidden` 渲染禁止访问空态（无重试按钮）。
   *
   * 页面据 `ActionResult.error.code === "FORBIDDEN"` 传入，避免把权限失败
   * 误当作可重试的服务故障。
   */
  errorType?: "error" | "forbidden";
  /** Skeleton 骨架屏行数，默认 4 */
  skeletonRows?: number;
  /** 字典文案覆盖（加载中/重试） */
  texts?: LoadingStateTexts;
}

/** 加载中卡片：文案 + Skeleton 骨架屏 */
function renderLoadingCard(
  semantic: ReturnType<typeof useIntlayer<"semantic">>,
  texts: LoadingStateTexts | undefined,
  skeletonRows: number,
): ReactNode {
  return (
    <Card>
      <CardContent className="flex flex-col gap-3 pt-6">
        <p className="text-sm text-muted-foreground">
          {texts?.loading ?? semantic["semantic.loading"] ?? ""}
        </p>
        {Array.from({ length: skeletonRows }, (_, i) => (
          <Skeleton key={`skeleton-row-${i}`} className="h-9 w-full" />
        ))}
      </CardContent>
    </Card>
  );
}

/** 错误状态：EmptyState(type=error|forbidden) + 错误描述 + 重试按钮 */
function renderErrorState(
  error: string,
  errorType: "error" | "forbidden" | undefined,
  semantic: ReturnType<typeof useIntlayer<"semantic">>,
  texts: LoadingStateTexts | undefined,
  onRetry: (() => void | Promise<void>) | undefined,
): ReactNode {
  if (errorType === "forbidden") {
    return <EmptyState type="forbidden" />;
  }

  return (
    <EmptyState
      type="error"
      description={error}
      action={
        onRetry ? (
          <Button
            onClick={() => {
              void onRetry();
            }}
          >
            {texts?.retry ?? semantic["semantic.retry"] ?? ""}
          </Button>
        ) : undefined
      }
    />
  );
}

/**
 * 数据加载状态三要素包装器。
 *
 * 统一管理 loading / error / isEmpty 三种状态，状态优先级为：
 * **loading > error > isEmpty**。
 *
 * - loading 时：渲染加载文案 + Skeleton 骨架屏（可配行数）
 * - error 时：渲染 EmptyState(type=error) + 错误描述 + 重试按钮
 * - isEmpty 时：渲染 EmptyState(type=empty)
 * - 否则：渲染 children
 *
 * @param props - 组件属性
 * @returns 当前状态对应的 JSX 元素
 *
 * @example
 * ```tsx
 * <LoadingState
 *   loading={isLoading}
 *   error={errorMessage}
 *   isEmpty={data.length === 0}
 *   onRetry={refetch}
 * >
 *   <UserTable data={data} />
 * </LoadingState>
 * ```
 */
export default function LoadingState({
  loading,
  error,
  isEmpty,
  children,
  emptyAction,
  onRetry,
  errorType,
  skeletonRows = 4,
  texts,
}: LoadingStateProps) {
  const semantic = useIntlayer("semantic");

  if (loading) {
    return renderLoadingCard(semantic, texts, skeletonRows);
  }

  // 权限失败没有错误文案也要渲染禁止访问空态（不是可重试故障）
  if (error || errorType === "forbidden") {
    return renderErrorState(error ?? "", errorType, semantic, texts, onRetry);
  }

  if (isEmpty) {
    return <EmptyState type="empty" action={emptyAction} />;
  }

  return children;
}
