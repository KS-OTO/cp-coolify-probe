"use client";

import { useIntlayer } from "next-intlayer";

import EmptyState from "@/components/semantic/EmptyState";
import { Button } from "@/components/ui/button";

/** 契约错误码：无权限（Server Action 透传的 `FORBIDDEN`） */
const FORBIDDEN_CODE = "FORBIDDEN";

export interface AdminQueryErrorStateProps {
  /** 已本地化的错误描述（服务端返回或前端兜底文案） */
  error: string;
  /** 契约错误码；`FORBIDDEN` 时渲染禁止访问空态而非普通错误 */
  code?: string | undefined;
  /** 重试回调（允许异步；缺省时不渲染按钮） */
  onRetry?: (() => void | Promise<void>) | undefined;
}

/**
 * 后台列表/详情统一错误态。
 *
 * 无权限（403）与普通失败（5xx/网络）需要不同引导：前者提示权限而非催促重试，
 * 因此按契约错误码分流到 `EmptyState` 的 `forbidden` / `error` 两态。
 */
export function AdminQueryErrorState({ error, code, onRetry }: AdminQueryErrorStateProps) {
  const shared = useIntlayer("admin-pages");
  const forbidden = code === FORBIDDEN_CODE;

  return (
    <EmptyState
      type={forbidden ? "forbidden" : "error"}
      {...(forbidden ? {} : { description: error })}
      action={
        forbidden || !onRetry ? null : (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              void onRetry();
            }}
            type="button"
          >
            {shared["admin-pages.retry"]}
          </Button>
        )
      }
    />
  );
}
