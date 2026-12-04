"use client";

import type { ReactNode } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { TableCell, TableRow } from "@/components/ui/table";

import { UserView } from "../user/user-view";

const CELLS: Record<string, ReactNode> = {
  select: <Skeleton className="size-4 rounded-md" />,
  user: <UserView isPending />,
  email: <Skeleton className="h-4 w-48 rounded-md" />,
  createdAt: <Skeleton className="h-4 w-36 rounded-md" />,
  role: <Skeleton className="h-4 w-16 rounded-md" />,
  teams: <Skeleton className="h-4 w-24 rounded-md" />,
  status: <Skeleton className="h-4 w-14 rounded-full" />,
  actions: (
    <div className="flex justify-end">
      <Skeleton className="size-8 rounded-md" />
    </div>
  ),
};

/**
 * 按当前可见列渲染的骨架行（1.7.33 官方方案）。
 *
 * @param props.columnIds - 表头实际渲染的列 ID 顺序（含 select/actions）
 * @returns 与表头对齐的骨架 TableRow
 */
export function OrganizationTableRowSkeleton({ columnIds }: { columnIds: readonly string[] }) {
  return (
    <TableRow data-testid="table-row-skeleton">
      {columnIds.map((id) => (
        <TableCell key={id}>{CELLS[id] ?? null}</TableCell>
      ))}
    </TableRow>
  );
}
