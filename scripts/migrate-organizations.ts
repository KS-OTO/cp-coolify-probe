/**
 * 组织模型迁移：旧自建 `organizations` → better-auth organization 插件表（v2.2 C6/M5）。
 *
 * 用法：
 *   bun --env-file=.env.local run scripts/migrate-organizations.ts            # dry-run（默认）
 *   bun --env-file=.env.local run scripts/migrate-organizations.ts --apply    # 写入插件表
 *   bun --env-file=.env.local run scripts/migrate-organizations.ts --apply --backup-confirmed --drop-legacy
 *
 * 规则：
 * - 保留原组织 ID（parent_id 树形引用不失效）
 * - name → name；description → metadata（**text 列，A-56**：存 JSON 字符串
 *   `{"description": "…"}`，与官方 adapter JSON.stringify 写态一致）；parent_id → parent_id
 * - slug 由 name 派生（小写 + 连字符），冲突追加序号；纯符号名称回退 org-<id前8位>
 * - 幂等：已存在的 organization.id 跳过（重复执行安全）
 * - memberCount 不迁移（插件以 member 表实时统计；旧表无成员关系数据）
 * - 删除旧表必须同时给出 `--apply --backup-confirmed --drop-legacy`（备份是执行前置人工动作）
 *
 * @remarks 迁移完成并验证后，运行 `bun run db:generate` 生成删除旧表的迁移，
 * 由常规发布流程应用（本脚本负责数据搬迁，不承担 schema 版本管理）。
 */
import postgres from "postgres";

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("❌ DATABASE_URL 未设置，请检查 .env.local");
  process.exit(1);
}

const apply = process.argv.includes("--apply");
const dropLegacy = process.argv.includes("--drop-legacy");
const backupConfirmed = process.argv.includes("--backup-confirmed");

if (dropLegacy && (!apply || !backupConfirmed)) {
  console.error("❌ 删除旧表需要同时提供 --apply 与 --backup-confirmed（先完成数据库备份）");
  process.exit(1);
}

const sql = postgres(DATABASE_URL, { max: 1, onnotice: () => undefined });

interface LegacyOrganizationRow {
  id: string;
  name: string;
  description: string | null;
  parent_id: string | null;
  created_at: Date;
  updated_at: Date;
}

/**
 * 由名称派生 slug（与 src/data/organizations.ts 同口径）。
 *
 * @param name - 组织名称
 * @returns slug（可能为空串）
 */
function slugify(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * 生成迁移期唯一 slug（基于已占用集合，避免多次查询）。
 *
 * @param name - 组织名称
 * @param id - 组织 ID（回退片段）
 * @param taken - 已占用 slug 集合（原地更新）
 * @returns 唯一 slug
 */
function allocateSlug(name: string, id: string, taken: Set<string>): string {
  const base = slugify(name) || `org-${id.slice(0, 8)}`;
  if (!taken.has(base)) {
    taken.add(base);
    return base;
  }
  for (let suffix = 2; suffix < 1000; suffix += 1) {
    const candidate = `${base}-${suffix}`;
    if (!taken.has(candidate)) {
      taken.add(candidate);
      return candidate;
    }
  }
  const fallback = `${base}-${id}`;
  taken.add(fallback);
  return fallback;
}

async function main(): Promise<void> {
  const legacyExists = await sql<{ table: string | null }[]>`
    SELECT to_regclass('public.organizations')::text AS table
  `;
  if (!legacyExists[0]?.table) {
    console.log("ℹ️  旧 organizations 表不存在（已迁移或空库），无需处理");
    return;
  }

  const rows = await sql<LegacyOrganizationRow[]>`
    SELECT id, name, description, parent_id, created_at, updated_at
    FROM organizations
    ORDER BY created_at, id
  `;
  const existing = await sql<{ id: string; slug: string }[]>`
    SELECT id, slug FROM organization
  `;
  const existingIds = new Set(existing.map((row) => row.id));
  const takenSlugs = new Set(existing.map((row) => row.slug));

  const pending = rows.filter((row) => !existingIds.has(row.id));
  console.log(
    `\n📦 旧组织 ${rows.length} 条；待迁移 ${pending.length} 条；已存在 ${existingIds.size} 条\n`,
  );

  for (const row of pending) {
    const slug = allocateSlug(row.name, row.id, takenSlugs);
    console.log(
      `${apply ? "→" : "·"} ${row.id}  ${JSON.stringify(row.name)}  slug=${slug}` +
        (row.parent_id ? `  parent=${row.parent_id}` : ""),
    );
    if (!apply) continue;
    await sql`
      INSERT INTO organization (id, name, slug, metadata, parent_id, created_at, updated_at)
      VALUES (
        ${row.id},
        ${row.name},
        ${slug},
        ${row.description ? JSON.stringify({ description: row.description }) : null},
        ${row.parent_id},
        ${row.created_at},
        ${row.updated_at}
      )
      ON CONFLICT (id) DO NOTHING
    `;
  }

  if (!apply) {
    console.log("\n🔍 dry-run 完成；加 --apply 写入插件表");
    return;
  }

  if (dropLegacy) {
    await sql`DROP TABLE organizations`;
    console.log("🗑️  旧 organizations 表已删除（备份确认前置，勿在未验证环境执行）");
  } else {
    console.log(
      "ℹ️  旧表保留；验证无误后加 --backup-confirmed --drop-legacy 删除，或走 db:generate 迁移",
    );
  }
  console.log("\n✅ 迁移完成");
}

await main().finally(() => {
  void sql.end();
});
