"use client";

import { useParams } from "next/navigation";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";

import { cn } from "cn";
import { useIntlayer } from "next-intlayer";

import { adminGetPermissionTree, adminGetRole } from "@/actions/roles";
import { adminListUsers } from "@/actions/users";
import EmptyState from "@/components/semantic/EmptyState";
import LoadingState from "@/components/semantic/LoadingState";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { isBuiltinRole } from "@/config/roles";
import { contractInput } from "@/lib/contract/input";
import { useAppFormatter } from "@/lib/i18n/use-app-formatter";
import { jsonArray, jsonObject } from "@/lib/json";

import PermissionTreeCard, { type PermissionNode } from "./permission-tree-card";

interface RoleDetail {
  id: string;
  name: string;
  description: string | null;
  permissions: string[];
  createdAt: string;
}

interface LinkedUser {
  id: string;
  name: string;
  email: string | null;
  banned: boolean;
}

/** admin-role-detail 字典类型 */
type RoleDetailDictionary = ReturnType<typeof useIntlayer<"admin-role-detail">>;

/** 角色徽章（内置红 / 自定义蓝） */
function renderRoleBadge(isBuiltin: boolean, name: string): ReactNode {
  return (
    <Badge
      variant="outline"
      className={cn(
        "font-normal",
        isBuiltin ? "bg-destructive/10 text-destructive" : "bg-info/10 text-info",
      )}
    >
      {name}
    </Badge>
  );
}

/** 关联用户表格行 */
function renderLinkedUserRow(u: LinkedUser, content: RoleDetailDictionary): ReactNode {
  return (
    <TableRow key={u.id}>
      <TableCell className="font-medium">{u.name}</TableCell>
      <TableCell className="max-w-[240px] truncate text-muted-foreground">
        {u.email ?? "-"}
      </TableCell>
      <TableCell>
        {u.banned ? (
          <Badge variant="outline" className="gap-1 bg-destructive/10 font-normal text-destructive">
            {content.statusBanned}
          </Badge>
        ) : (
          <Badge variant="outline" className="gap-1 bg-success/10 font-normal text-success">
            {content.statusActive}
          </Badge>
        )}
      </TableCell>
    </TableRow>
  );
}

/** 关联用户卡：标题 + 表格（无关联用户时 EmptyState） */
function renderLinkedUsersCard(
  isBuiltin: boolean,
  linkedUsers: LinkedUser[] | null,
  content: RoleDetailDictionary,
): ReactNode {
  return (
    <Card>
      <CardContent>
        <h2 className="mb-4 text-base font-semibold">
          {isBuiltin
            ? content.linkedUsersCard.replace("{count}", String(linkedUsers?.length ?? 0))
            : content.linkedUsersCardPlain}
        </h2>
        {isBuiltin && linkedUsers && linkedUsers.length > 0 ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{content.colName}</TableHead>
                <TableHead>{content.colEmail}</TableHead>
                <TableHead>{content.colStatus}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>{linkedUsers.map((u) => renderLinkedUserRow(u, content))}</TableBody>
          </Table>
        ) : (
          <EmptyState
            type="empty"
            fullscreen={false}
            description={isBuiltin ? content.linkedUsersEmpty : content.customRoleHint}
          />
        )}
      </CardContent>
    </Card>
  );
}

/** 权限树出参 → 组件节点（形状不符的条目丢弃，组件内还有目录兜底） */
function toPermissionNodes(data: unknown): PermissionNode[] {
  return (jsonArray(data) ?? []).filter(
    (node): node is PermissionNode => typeof jsonObject(node)?.key === "string",
  );
}

/**
 * 角色详情页（真实数据驱动）。
 * Client 组件 + Server Action 获取数据。
 */
export default function RoleDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id ?? "";
  const content = useIntlayer("admin-role-detail");
  const { formatDate } = useAppFormatter();
  const [role, setRole] = useState<RoleDetail | null>(null);
  const [linkedUsers, setLinkedUsers] = useState<LinkedUser[] | null>(null);
  const [permissionTree, setPermissionTree] = useState<PermissionNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const [res, treeRes] = await Promise.all([adminGetRole(id), adminGetPermissionTree()]);
      // 独立取消检查（react-doctor：await 后 setState 竞态防护）
      if (cancelled) return;
      setForbidden(!res.ok && res.error?.code === "FORBIDDEN");
      if (treeRes.ok) setPermissionTree(toPermissionNodes(treeRes.data));
      if (res.ok) {
        const roleData = contractInput<RoleDetail>(res.data);
        setRole(roleData);
        // 内置角色（users.role 枚举）查询真实关联用户；自定义角色为独立 RBAC 体系
        if (isBuiltinRole(roleData.name)) {
          const usersRes = await adminListUsers({
            page: 1,
            pageSize: 50,
            role: roleData.name,
            sortBy: "createdAt",
            sortDirection: "desc",
          });
          // 第二次 await 后必须复查取消标志（react-doctor：await 后 setState 竞态）
          if (cancelled) return;
          if (usersRes.ok) {
            const list = contractInput<{ items: LinkedUser[] }>(usersRes.data);
            setLinkedUsers(list.items);
          }
        } else {
          setLinkedUsers([]);
        }
      }
      setLoading(false);
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (loading) {
    return <LoadingState loading error={null} isEmpty={false} />;
  }

  if (forbidden) {
    return <EmptyState type="forbidden" />;
  }

  if (!role) {
    return <EmptyState type="empty" title={content.roleNotFound} />;
  }

  const isBuiltin = isBuiltinRole(role.name);
  const permissions = role.permissions ?? [];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{role.name}</h1>
      </div>

      <Card>
        <CardContent className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
          <div className="space-y-1">
            <p className="text-sm text-muted-foreground">{content.labelId}</p>
            <p className="break-all text-sm font-medium">{role.id}</p>
          </div>
          <div className="space-y-1">
            <p className="text-sm text-muted-foreground">{content.labelName}</p>
            <p>{renderRoleBadge(isBuiltin, role.name)}</p>
          </div>
          <div className="space-y-1">
            <p className="text-sm text-muted-foreground">{content.labelDescription}</p>
            <p className="text-sm font-medium">{role.description ?? "-"}</p>
          </div>
          <div className="space-y-1">
            <p className="text-sm text-muted-foreground">{content.labelCreatedAt}</p>
            <p className="text-sm font-medium">
              {formatDate(new Date(role.createdAt), { dateStyle: "medium", timeStyle: "short" })}
            </p>
          </div>
        </CardContent>
      </Card>

      <PermissionTreeCard
        key={role.id}
        roleId={role.id}
        roleName={role.name}
        permissions={permissions}
        tree={permissionTree}
      />

      {renderLinkedUsersCard(isBuiltin, linkedUsers, content)}
    </div>
  );
}
