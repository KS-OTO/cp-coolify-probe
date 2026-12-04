/**
 * 管理台 API Key 列表（归属类型 / 组织 / 签发人 / 归属人补齐）。
 *
 * 单一事实源口径同 `./api-keys`：插件 `apikey` 表优先，legacy `api_keys` 表在
 * A-26 只读窗口内一并展示。本模块只做只读投影与批量补齐，不触碰签发/吊销。
 *
 * 安全红线：keyHash / 摘要 / 明文永不出 DTO（契约 §5.8 / §11 红线 1）。
 *
 * @remarks 管理台列表上限 100 条；用户/组织名按去重 ID 批量查询，避免逐行 N+1。
 */
import "server-only";
import { desc, eq, inArray } from "drizzle-orm";

import { db } from "@/db";
import { recordOf } from "@/db/rows";
import { apikey } from "@/db/schema/api-key";
import { apiKeys } from "@/db/schema/api-keys";
import { organizationTable } from "@/db/schema/organization-plugin";
import { users } from "@/db/schema/users";

import type { ApiKeyDTO } from "./api-keys";
import {
  API_KEY_ORGANIZATION_CONFIG_ID,
  pluginToDTO,
  readApiKeyCreatedBy,
  toDTO,
} from "./api-keys-mappers";

/** 归属人投影（用户缺失时为 null，UI 展示「未知」占位） */
export interface AdminApiKeyOwner {
  id: string;
  name: string;
  email: string | null;
}

/** 管理台 Key 列表项（含归属类型、引用、签发人与归属人） */
export interface AdminApiKeyDTO extends ApiKeyDTO {
  /** default=用户级；organization=组织级 */
  configId: "default" | "organization";
  /** default=用户 ID；organization=组织 ID；legacy=用户 ID */
  referenceId: string;
  /** 官方 `metadata.createdBy`（legacy 行恒为 null） */
  createdBy: string | null;
  /** 组织 ID（仅 organization 配置） */
  organizationId: string | null;
  /** 组织名称（组织缺失回落 null） */
  organizationName: string | null;
  /** 归属人：default=referenceId 用户；organization=createdBy 用户 */
  owner: AdminApiKeyOwner | null;
}

/** 插件行基础投影（尚未补齐用户/组织名） */
type PendingAdminKey = Omit<AdminApiKeyDTO, "organizationName" | "owner">;

/**
 * 插件行 → 管理台基础投影（配置 ID 收敛为契约枚举）。
 *
 * @param row - `apikey` 行
 * @returns 基础投影（含 referenceId / createdBy / organizationId）
 */
function pluginToPending(row: typeof apikey.$inferSelect): PendingAdminKey {
  const configId = row.configId === API_KEY_ORGANIZATION_CONFIG_ID ? "organization" : "default";
  return {
    ...pluginToDTO(row),
    configId,
    referenceId: row.referenceId,
    createdBy: readApiKeyCreatedBy(row.metadata),
    organizationId: configId === "organization" ? row.referenceId : null,
  };
}

/**
 * legacy 行 → 管理台基础投影（用户级、无 metadata.createdBy）。
 *
 * @param row - `api_keys` 行
 * @returns 基础投影（referenceId = userId）
 */
function legacyToPending(row: typeof apiKeys.$inferSelect): PendingAdminKey {
  return {
    ...toDTO(row),
    configId: "default",
    referenceId: row.userId,
    createdBy: null,
    organizationId: null,
  };
}

/**
 * 解析某行的归属人 ID：组织 Key 取签发人，用户 Key 取引用 ID。
 *
 * @param row - 基础投影
 * @returns 归属人 ID（组织 Key 缺少 createdBy 时为 null）
 */
function ownerIdOf(row: PendingAdminKey): string | null {
  return row.configId === "organization" ? row.createdBy : row.referenceId;
}

/** 扫描上限：两表各取该条数后合并（超出即 `capped=true`），避免无界全表加载 */
export const ADMIN_API_KEY_SCAN_LIMIT = 500;

/** 管理台分页查询参数（契约已校验/收敛默认值） */
export interface AdminApiKeyQuery {
  page: number;
  pageSize: number;
  search: string | null;
}

/** 管理台分页结果 */
export interface AdminApiKeyPage {
  items: AdminApiKeyDTO[];
  total: number;
  /** 扫描窗口被截断：结果集可能不完整，UI 提示缩小搜索范围 */
  capped: boolean;
}

/**
 * 管理台 Key 分页查询（服务端搜索 + 分页 + 归属补齐）。
 *
 * 数据源＝插件 `apikey` 表 + legacy `api_keys` 表（A-26 只读窗口）。两表各按创建
 * 时间倒序扫描 {@link ADMIN_API_KEY_SCAN_LIMIT}+1 行，合并后统一做搜索、排序与切片，
 * 因此分页与总数由服务端决定，客户端不再持有全量结果。
 *
 * 组织 Key 的 `referenceId` 是 orgId，归属人取 `metadata.createdBy`；缺失时
 * `owner=null`，由管理台展示「创建人未知」。
 *
 * @param query - 页码（1 基）、每页条数与搜索词（null＝不过滤）
 * @returns 当前页条目、过滤后总数与截断标记（不含 keyHash / 明文）
 */
export async function pageApiKeysForAdmin(query: AdminApiKeyQuery): Promise<AdminApiKeyPage> {
  const { pending, capped } = await loadScannedKeys();
  const matched = (await enrichAdminKeys(pending)).filter((row) =>
    matchesAdminSearch(row, query.search),
  );
  matched.sort(compareAdminKeys);
  const start = (query.page - 1) * query.pageSize;
  return { items: matched.slice(start, start + query.pageSize), total: matched.length, capped };
}

/**
 * 扫描两表并合并为基础投影（各取 `SCAN_LIMIT+1` 行以判定截断）。
 *
 * @returns 未补齐归属名称的列表项与截断标记
 */
async function loadScannedKeys(): Promise<{ pending: PendingAdminKey[]; capped: boolean }> {
  const scan = ADMIN_API_KEY_SCAN_LIMIT + 1;
  const [pluginRows, legacyRows] = await Promise.all([
    db.select().from(apikey).orderBy(desc(apikey.createdAt)).limit(scan),
    db.select().from(apiKeys).orderBy(desc(apiKeys.createdAt)).limit(scan),
  ]);
  const capped =
    pluginRows.length > ADMIN_API_KEY_SCAN_LIMIT || legacyRows.length > ADMIN_API_KEY_SCAN_LIMIT;
  const pending = [
    ...pluginRows.slice(0, ADMIN_API_KEY_SCAN_LIMIT).map(pluginToPending),
    ...legacyRows.slice(0, ADMIN_API_KEY_SCAN_LIMIT).map(legacyToPending),
  ];
  return { pending, capped };
}

/**
 * 批量补齐归属人/组织名（去重后各一次 IN 查询，避免逐行 N+1）。
 *
 * @param pending - 尚未补齐名称的基础投影
 * @returns 补齐后的列表项（保持入参顺序）
 */
async function enrichAdminKeys(pending: PendingAdminKey[]): Promise<AdminApiKeyDTO[]> {
  const ownerIds = [...new Set(pending.map(ownerIdOf).filter((id): id is string => id !== null))];
  const organizationIds = [
    ...new Set(pending.map((row) => row.organizationId).filter((id): id is string => id !== null)),
  ];
  const userRows =
    ownerIds.length > 0
      ? await db
          .select({ id: users.id, name: users.name, email: users.email })
          .from(users)
          .where(inArray(users.id, ownerIds))
      : [];
  const organizationRows =
    organizationIds.length > 0
      ? await db
          .select({ id: organizationTable.id, name: organizationTable.name })
          .from(organizationTable)
          .where(inArray(organizationTable.id, organizationIds))
      : [];
  const owners = new Map<string, AdminApiKeyOwner>();
  for (const user of userRows) {
    owners.set(user.id, { id: user.id, name: user.name, email: user.email });
  }
  const organizationNames = new Map(organizationRows.map((row) => [row.id, row.name] as const));
  return pending.map((row) => {
    const ownerId = ownerIdOf(row);
    return {
      ...row,
      organizationName:
        row.organizationId !== null ? (organizationNames.get(row.organizationId) ?? null) : null,
      owner: ownerId !== null ? (owners.get(ownerId) ?? null) : null,
    };
  });
}

/**
 * 搜索匹配（名称/前缀/引用/签发人/组织名/归属人姓名与邮箱，大小写不敏感）。
 *
 * @param key - 已补齐归属信息的列表项
 * @param search - 搜索词（null/空白＝全部命中）
 * @returns 是否命中
 */
function matchesAdminSearch(key: AdminApiKeyDTO, search: string | null): boolean {
  const needle = search?.trim().toLowerCase();
  if (!needle) return true;
  return [
    key.name,
    key.prefix,
    key.referenceId,
    key.createdBy,
    key.organizationName,
    key.owner?.name,
    key.owner?.email,
  ].some((value) => value?.toLowerCase().includes(needle));
}

/**
 * 稳定排序：创建时间倒序，同一时间戳按 id 倒序（跨表合并时避免边界抖动）。
 *
 * @param a - 列表项
 * @param b - 列表项
 * @returns 比较结果
 */
function compareAdminKeys(a: AdminApiKeyDTO, b: AdminApiKeyDTO): number {
  const delta = b.createdAt.getTime() - a.createdAt.getTime();
  return delta !== 0 ? delta : b.id.localeCompare(a.id);
}

/**
 * 官方客户端创建后补齐可信签发人（`metadata.createdBy`）。
 *
 * 仅由认证服务端钩子在会话可用时调用；保留 metadata 其它字段。
 *
 * @param id - `apikey` 行 ID
 * @param createdBy - 当前会话用户 ID
 * @returns 是否更新（行不存在/已是同一签发人返回 false）
 */
export async function setApiKeyCreatedBy(id: string, createdBy: string): Promise<boolean> {
  const [row] = await db
    .select({ metadata: apikey.metadata })
    .from(apikey)
    .where(eq(apikey.id, id))
    .limit(1);
  if (!row || readApiKeyCreatedBy(row.metadata) === createdBy) return false;
  const current = parseApiKeyMetadata(row.metadata);
  await db
    .update(apikey)
    .set({ metadata: JSON.stringify({ ...current, createdBy }) })
    .where(eq(apikey.id, id));
  return true;
}

/** metadata 列/响应归一为对象（与 readApiKeyCreatedBy 同口径） */
function parseApiKeyMetadata(metadata: unknown): Record<string, unknown> {
  if (metadata && typeof metadata === "object" && !Array.isArray(metadata)) {
    return recordOf(metadata) ?? {};
  }
  if (typeof metadata !== "string") return {};
  try {
    return recordOf(JSON.parse(metadata)) ?? {};
  } catch {
    return {};
  }
}
