import Link from "next/link";

import { getLocalizedUrl } from "intlayer";
import { ArrowLeft, LayoutDashboard } from "lucide-react";

import { ErrorState } from "@/components/layout/ErrorState";
import { Button } from "@/components/ui/button";

/**
 * 404 内容（root 兜底页与 [locale] 页复用——统一品牌与排版）。
 *
 * 基于共享 ErrorState 骨架（错误页状态族：404/403/500 同构图），
 * 状态 Badge「错误 404」+ 超大装饰 404 + 主次操作（返回首页/前往控制台）。
 * 操作按钮用 `Button asChild + Link`（避免 `<a><button>` 嵌套交互元素）。
 *
 * @param props - 字典文案与 locale
 * @param props.content - not-found 字典内容（Intlayer 节点/string 均可）
 * @param props.locale - 当前语言（链接生成）
 * @param props.showGoDashboard - 是否显示「前往控制台」次操作
 * @returns 404 内容区 JSX
 */
export function NotFoundContent({
  content,
  locale,
  showGoDashboard = true,
}: {
  content: {
    statusLabel: string;
    title: string;
    description: string;
    backHome: string;
    goDashboard: string;
    supportHint: string;
  };
  locale: string;
  showGoDashboard?: boolean;
}) {
  return (
    <ErrorState content={content} statusText="404" titleId="not-found-title">
      <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
        <Button asChild className="w-full sm:w-auto">
          <Link href={getLocalizedUrl("/", locale)}>
            <ArrowLeft data-icon="inline-start" aria-hidden="true" />
            {content.backHome}
          </Link>
        </Button>
        {showGoDashboard ? (
          <Button asChild variant="outline" className="w-full sm:w-auto">
            <Link href={getLocalizedUrl("/dashboard", locale)}>
              <LayoutDashboard data-icon="inline-start" aria-hidden="true" />
              {content.goDashboard}
            </Link>
          </Button>
        ) : null}
      </div>
    </ErrorState>
  );
}
