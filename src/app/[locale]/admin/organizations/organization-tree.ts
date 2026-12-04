/**
 * 组织树构建与父级选项展平（纯函数，供组织页与表单对话框复用）。
 *
 * 抽出自 `page.tsx`（单文件 500 行硬约束），行为与原地实现一致：
 * 顶层为 `parentId === null`，编辑时排除自身节点防止自选父级。
 */

/** 组织列表行（Server Action 返回的最小字段集）。 */
export interface AdminOrgItem {
  /** 组织 ID */
  id: string;
  /** 组织名称 */
  name: string;
  /** 描述（可空） */
  description: string | null;
  /** 父组织 ID（顶层为 null） */
  parentId: string | null;
  /** 成员数（只读统计） */
  memberCount: number;
  /** 创建时间（ISO 字符串） */
  createdAt: string;
}

/** 组织树节点（Select 选项树形态）。 */
export interface OrgTreeNode {
  /** 节点标题 */
  title: string;
  /** 节点值（组织 ID） */
  value: string;
  /** 子节点 */
  children: OrgTreeNode[];
}

/** 「顶层组织」选项值（Select 不接受空字符串）。 */
export const ROOT_OPTION_VALUE = "__root__";

/**
 * 将组织列表构建为组织树。
 *
 * @param orgs - 组织列表
 * @param excludeId - 需要排除的组织 ID（编辑时排除自身）
 * @returns 顶层节点数组
 */
export function buildOrgTree(orgs: AdminOrgItem[], excludeId?: string): OrgTreeNode[] {
  const byParent = new Map<string | null, AdminOrgItem[]>();
  for (const org of orgs) {
    if (org.id === excludeId) continue;
    const list = byParent.get(org.parentId) ?? [];
    list.push(org);
    byParent.set(org.parentId, list);
  }
  const build = (parentId: string | null): OrgTreeNode[] =>
    (byParent.get(parentId) ?? []).map((org) => ({
      title: org.name,
      value: org.id,
      children: build(org.id),
    }));
  return build(null);
}

/**
 * 将组织树展平为 Select 选项（全角空格缩进表示层级）。
 *
 * @param nodes - 组织树
 * @param depth - 当前深度（递归用）
 * @param out - 累积结果（递归用）
 * @returns 选项数组
 */
export function flattenOrgTree(
  nodes: OrgTreeNode[],
  depth = 0,
  out: { value: string; label: string }[] = [],
): { value: string; label: string }[] {
  for (const node of nodes) {
    out.push({ value: node.value, label: `${"　".repeat(depth)}${node.title}` });
    flattenOrgTree(node.children, depth + 1, out);
  }
  return out;
}
