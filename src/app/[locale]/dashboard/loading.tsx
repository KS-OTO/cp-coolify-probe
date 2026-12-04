import { Skeleton } from "@/components/ui/skeleton";

/**
 * Dashboard 路由级加载边界（2026-08 体验审查：服务端导航首字节等待期间
 * 提供即时反馈——此前无 loading.tsx，慢页在首字节前无任何变化）。
 *
 * @returns 页面骨架 JSX
 */
export default function DashboardLoading() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-label="加载中">
      <div className="space-y-2">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-64" />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Skeleton className="h-24 rounded-lg" />
        <Skeleton className="h-24 rounded-lg" />
        <Skeleton className="h-24 rounded-lg" />
      </div>
      <Skeleton className="h-32 rounded-lg" />
      <Skeleton className="h-48 rounded-lg" />
    </div>
  );
}
