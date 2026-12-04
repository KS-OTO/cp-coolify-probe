import { Skeleton } from "@/components/ui/skeleton";

/**
 * Admin 后台路由级加载边界（2026-08 体验审查：admin 各页跨洋 3-15s，
 * 首字节前无反馈会打断管理操作流程）。
 *
 * @returns 页面骨架 JSX
 */
export default function AdminLoading() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-label="加载中">
      <div className="flex items-center justify-between">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-9 w-28" />
      </div>
      <Skeleton className="h-64 rounded-lg" />
    </div>
  );
}
