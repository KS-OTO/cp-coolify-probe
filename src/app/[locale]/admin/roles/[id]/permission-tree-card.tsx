"use client";

import { useState, type ReactNode } from "react";

import { useIntlayer } from "next-intlayer";
import { toast } from "sonner";

import { adminUpdateRolePermissions } from "@/actions/roles";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { isBuiltinRole } from "@/config/roles";
import { API_KEY_SCOPES, RBAC_PERMISSION_POINTS } from "@/lib/auth/permission-catalog";

/** 权限树节点（服务端 `roles.permissions` 出参的形状子集） */
export interface PermissionNode {
  key: string;
  group: string;
}

/** 渲染分组：资源名 + 该组权限点（顺序与契约目录一致） */
export interface PermissionGroup {
  name: string;
  keys: string[];
}

/** `roles.permissions` 可存储的权限点（API Key 授权动作不入库，见目录注释） */
const RBAC_KEY_SET: ReadonlySet<string> = new Set(RBAC_PERMISSION_POINTS);

/**
 * 权限点 → 资源分组（与服务端 PERMISSION_TREE 的 group 语义一致）。
 *
 * - RBAC 点：`users.view` → `users`
 * - API scope：`internal:rule-data:read` → `internal:rule-data`、`organization:read` → `organization`
 */
export function permissionGroupOf(key: string): string {
  const [head = key, second] = key.split(":");
  if (head === "internal") return second ? `${head}:${second}` : head;
  const [resource = head] = head.split(".");
  return resource;
}

/**
 * 权限点列表 → 按资源分组（保持入参顺序）。
 *
 * @param keys - 权限点 key 列表
 * @returns 按资源首次出现顺序排列的分组
 */
function groupByResource(keys: readonly string[]): PermissionGroup[] {
  const groups: PermissionGroup[] = [];
  const byName = new Map<string, PermissionGroup>();
  for (const key of keys) {
    const name = permissionGroupOf(key);
    let bucket = byName.get(name);
    if (!bucket) {
      bucket = { name, keys: [] };
      byName.set(name, bucket);
      groups.push(bucket);
    }
    bucket.keys.push(key);
  }
  return groups;
}

/**
 * 构建可编辑权限树：优先服务端节点顺序，缺失的 RBAC 点按目录兜底补齐（去重）。
 *
 * @param nodes - `adminGetPermissionTree` 返回的节点（可能为空/部分）
 * @returns 按首次出现顺序排列的分组
 */
export function buildPermissionGroups(nodes: readonly PermissionNode[]): PermissionGroup[] {
  const ordered: string[] = [];
  const seen = new Set<string>();
  for (const node of nodes) {
    if (seen.has(node.key) || !RBAC_KEY_SET.has(node.key)) continue;
    seen.add(node.key);
    ordered.push(node.key);
  }
  for (const key of RBAC_PERMISSION_POINTS) {
    if (seen.has(key)) continue;
    seen.add(key);
    ordered.push(key);
  }
  return groupByResource(ordered);
}

/** 仅管理员生效的 API Key 授权动作（只读展示，不参与角色权限保存） */
const SCOPE_GROUPS: readonly PermissionGroup[] = groupByResource(API_KEY_SCOPES);

/** 角色已有权限 → 勾选集合（仅 RBAC 点；API Key scope 与未知 key 丢弃） */
function toSelection(permissions: readonly string[]): Set<string> {
  return new Set(permissions.filter((permission) => RBAC_KEY_SET.has(permission)));
}

/** 勾选集合 → 稳定序列（排序后换行拼接，用于脏检查） */
function fingerprint(selection: ReadonlySet<string>): string {
  return [...selection].toSorted().join("\n");
}

/** 服务端返回体里的权限数组（形状不符时返回 null，回退到本地勾选） */
function savedPermissionsOf(data: unknown): string[] | null {
  if (!data || typeof data !== "object" || !("permissions" in data)) return null;
  const { permissions } = data;
  if (!Array.isArray(permissions)) return null;
  return permissions.filter((permission): permission is string => typeof permission === "string");
}

/**
 * 编辑态：勾选集合 + 脏检查 + 保存。
 *
 * 保存失败保留用户勾选；成功以服务端返回的权限为新基线（非 admin 操作者的
 * 权限过滤在 procedure 内完成，本地不猜测结果）。
 */
function usePermissionEditor(roleId: string, permissions: readonly string[]) {
  const [selected, setSelected] = useState<Set<string>>(() => toSelection(permissions));
  const [baseline, setBaseline] = useState(() => fingerprint(toSelection(permissions)));
  const [busy, setBusy] = useState(false);

  const toggleNode = (key: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleGroup = (keys: readonly string[], allSelected: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const key of keys) {
        if (allSelected) next.delete(key);
        else next.add(key);
      }
      return next;
    });
  };

  const save = async (messages: { success: ReactNode; failure: ReactNode }) => {
    setBusy(true);
    let res: Awaited<ReturnType<typeof adminUpdateRolePermissions>>;
    try {
      res = await adminUpdateRolePermissions({
        roleId,
        permissions: [...selected].toSorted(),
      });
    } finally {
      setBusy(false);
    }
    if (!res.ok) {
      toast.error(messages.failure);
      return;
    }
    const next = toSelection(savedPermissionsOf(res.data) ?? [...selected]);
    setSelected(next);
    setBaseline(fingerprint(next));
    toast.success(messages.success);
  };

  return {
    selected,
    busy,
    dirty: fingerprint(selected) !== baseline,
    toggleNode,
    toggleGroup,
    save,
  };
}

interface GroupFieldsetProps {
  group: PermissionGroup;
  selected: ReadonlySet<string>;
  disabled: boolean;
  onToggleNode: (key: string) => void;
  onToggleGroup: (keys: readonly string[], allSelected: boolean) => void;
}

/** 单个资源分组：三态父节点 + 子节点勾选 */
function PermissionGroupFieldset({
  group,
  selected,
  disabled,
  onToggleNode,
  onToggleGroup,
}: GroupFieldsetProps) {
  const allSelected = group.keys.every((key) => selected.has(key));
  const someSelected = group.keys.some((key) => selected.has(key));
  return (
    <fieldset className="space-y-2">
      <div className="flex items-center gap-2">
        <Checkbox
          aria-label={`group-${group.name}`}
          checked={allSelected ? true : someSelected ? "indeterminate" : false}
          onCheckedChange={() => onToggleGroup(group.keys, allSelected)}
          disabled={disabled}
        />
        <span className="text-sm font-medium">{group.name}</span>
      </div>
      <div className="ml-6 grid gap-2 sm:grid-cols-2">
        {group.keys.map((key) => (
          <div key={key} className="flex items-center gap-2">
            <Checkbox
              id={`perm-${key}`}
              aria-label={key}
              checked={selected.has(key)}
              onCheckedChange={() => onToggleNode(key)}
              disabled={disabled}
            />
            <label htmlFor={`perm-${key}`} className="text-sm">
              {key}
            </label>
          </div>
        ))}
      </div>
    </fieldset>
  );
}

/** 仅管理员生效的 API Key scope（只读展示，不可勾选/保存） */
function AdminOnlyScopes({ hint, badge }: { hint: ReactNode; badge: ReactNode }) {
  return (
    <div className="mt-6 space-y-4 border-t pt-4" data-testid="admin-only-scopes">
      <p className="text-xs text-muted-foreground">{hint}</p>
      {SCOPE_GROUPS.map((group) => (
        <div key={group.name} className="space-y-2">
          <div className="flex items-center gap-2">
            <Checkbox aria-label={`scope-group-${group.name}`} disabled />
            <span className="text-sm font-medium">{group.name}</span>
          </div>
          <div className="ml-6 grid gap-2 sm:grid-cols-2">
            {group.keys.map((key) => (
              <div key={key} className="flex items-center gap-2">
                <Checkbox aria-label={key} disabled />
                <span className="text-sm">{key}</span>
                <Badge variant="outline" className="font-normal">
                  {badge}
                </Badge>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export interface PermissionTreeCardProps {
  roleId: string;
  roleName: string;
  /** 角色当前权限（保存成功后以服务端返回的权限为准） */
  permissions: readonly string[];
  /** 服务端权限树节点（空数组时按契约目录兜底分组） */
  tree: readonly PermissionNode[];
}

/**
 * 角色权限树卡：资源分组 + 三态父节点 + 子节点勾选。
 *
 * - 勾选/取消子节点由分组父节点汇总为全选/半选（indeterminate）
 * - 取消父节点清空该组全部子节点；勾选父节点补齐该组全部子节点
 * - 内置角色只读（服务端 `assertRoleMutation` 兜底）；保存失败保留勾选
 */
export default function PermissionTreeCard({
  roleId,
  roleName,
  permissions,
  tree,
}: PermissionTreeCardProps) {
  const content = useIntlayer("admin-role-detail");
  const groups = buildPermissionGroups(tree);
  const readOnly = isBuiltinRole(roleName);
  const { selected, busy, dirty, toggleNode, toggleGroup, save } = usePermissionEditor(
    roleId,
    permissions,
  );

  return (
    <Card>
      <CardContent>
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold">
            {content.permissionsCard.replace("{count}", String(selected.size))}
          </h2>
          {readOnly ? null : (
            <Button
              size="sm"
              onClick={() =>
                void save({
                  success: content.permissionsSaved,
                  failure: content.permissionsSaveFailed,
                })
              }
              disabled={busy || !dirty}
            >
              {busy ? content.permissionsSaving : content.permissionsSave}
            </Button>
          )}
        </div>
        {readOnly ? (
          <p className="mb-4 text-sm text-muted-foreground">{content.builtinPermissionsLocked}</p>
        ) : null}
        <div className="space-y-4" data-testid="permission-tree">
          {groups.map((group) => (
            <PermissionGroupFieldset
              key={group.name}
              group={group}
              selected={selected}
              disabled={readOnly || busy}
              onToggleNode={toggleNode}
              onToggleGroup={toggleGroup}
            />
          ))}
        </div>
        <AdminOnlyScopes hint={content.adminOnlyScopesHint} badge={content.adminOnlyBadge} />
      </CardContent>
    </Card>
  );
}
