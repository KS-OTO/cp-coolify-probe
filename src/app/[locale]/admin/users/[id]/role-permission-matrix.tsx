"use client";

import { useIntlayer } from "next-intlayer";

import EmptyState from "@/components/semantic/EmptyState";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { adminStatementsForRole } from "@/lib/auth/admin-statements";
import { jsonArray } from "@/lib/json";

/** 矩阵行（资源 → 语句列表） */
interface MatrixRow {
  resource: string;
  permissions: string[];
}

/**
 * 角色权限矩阵（只读）。
 *
 * @remarks
 * 数据源为 `@/lib/auth/admin-statements`（与服务端 `admin({ roles })` 同一
 * 常量）：`admin` 展示官方全集（含追加的 `impersonate-admins`），
 * `normal-user` / `paid-user` 展示官方 `user` 空集，自定义角色无内置语句。
 *
 * 为什么不做「按角色实时鉴权」：官方 `hasPermission` 校验的是**当前调用者**
 * 对给定权限的判定，无法查询任意目标角色的权限矩阵；要支持自定义角色需读
 * `access` 配置并在服务端求值，成本远大于本轮收益（Ticket 允许只读展示）。
 *
 * @param props - 目标用户当前角色
 * @returns 只读矩阵卡片
 */
export function RolePermissionMatrix({ role }: { role: string }): React.ReactNode {
  const content = useIntlayer("admin-user-detail");
  const statements = adminStatementsForRole(role);

  if (!statements) {
    return (
      <Card>
        <CardContent>
          <EmptyState type="empty" fullscreen={false} description={content.permissionsNoBuiltin} />
        </CardContent>
      </Card>
    );
  }

  const rows: MatrixRow[] = Object.entries(statements).map(([resource, permissions]) => ({
    resource,
    permissions:
      jsonArray(permissions)?.filter(
        (permission): permission is string => typeof permission === "string",
      ) ?? [],
  }));

  return (
    <Card>
      <CardContent className="flex flex-col gap-3">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{content.colResource}</TableHead>
              <TableHead>{content.colPermission}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.resource}>
                <TableCell className="font-medium">{row.resource}</TableCell>
                <TableCell>
                  {row.permissions.length > 0 ? (
                    <span className="flex flex-wrap gap-1">
                      {row.permissions.map((permission) => (
                        <code
                          key={permission}
                          className="rounded bg-muted px-1.5 py-0.5 text-xs font-mono"
                        >
                          {permission}
                        </code>
                      ))}
                    </span>
                  ) : (
                    <span className="text-sm text-muted-foreground">
                      {String(content.permissionsNone)}
                    </span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <p className="text-xs text-muted-foreground">{String(content.permissionsReadOnlyNote)}</p>
      </CardContent>
    </Card>
  );
}
