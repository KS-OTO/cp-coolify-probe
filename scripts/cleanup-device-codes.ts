/**
 * device_code 过期行清理（better-auth deviceAuthorization 插件，RFC 8628）。
 *
 * 插件只在轮询时惰性判定过期，不会主动删除 `device_code` 行；过期记录会无限累积。
 * 本脚本删除 `expires_at < now()` 的全部行（含 pending / approved / denied），
 * 幂等且可重复执行。
 *
 * 用法：
 *   bun --env-file=.env.local run scripts/cleanup-device-codes.ts            # 执行删除
 *   bun --env-file=.env.local run scripts/cleanup-device-codes.ts --dry-run  # 只统计
 *
 * 建议由 CI 定时任务（cron）每日执行一次；脚本本身不注册调度。
 *
 * @remarks 仅删除按 `expires_at` 判定的过期行；未过期但已 approved 的行保留，
 * 供设备在有效期内完成首次 token 换取（官方插件按 expires_at 拒绝，不会误放行）。
 */
import postgres from "postgres";

/** 清理选项（测试/运维入口可注入连接串与基准时间） */
export interface CleanupDeviceCodesOptions {
  /** true = 只统计不删除（`--dry-run`） */
  dryRun?: boolean;
  /** 数据库连接串（缺省读 DATABASE_URL） */
  url?: string;
  /** 过期判定基准时间（缺省当前时间；测试注入固定值） */
  now?: Date;
}

/** 清理结果计数 */
export interface CleanupDeviceCodesResult {
  /** 基准时间之前已过期的行数 */
  expired: number;
  /** 实际删除的行数（dry-run 恒 0） */
  deleted: number;
}

/**
 * 解析 CLI 参数（纯函数，可单测）。
 *
 * @param argv - 不含 `bun`/脚本路径的参数
 * @returns dryRun 标志（默认 false = 执行删除）
 */
export function parseArgs(argv: readonly string[]): { dryRun: boolean } {
  return { dryRun: argv.includes("--dry-run") };
}

/**
 * 结果摘要（纯函数，CLI 与测试共用同一文案来源）。
 *
 * @param result - 清理结果
 * @returns 单行输出文案
 */
export function summarizeCleanup(result: CleanupDeviceCodesResult): string {
  return result.deleted === 0
    ? `[cleanup-device-codes] dry-run：待删除 ${result.expired} 行（未写入）`
    : `[cleanup-device-codes] 已删除 ${result.deleted} 行（过期总数 ${result.expired}）`;
}

/**
 * 删除过期设备授权码。
 *
 * dry-run 与写入共用同一条时间谓词，避免「统计口径与删除口径不一致」。
 *
 * @param opts - 清理选项
 * @returns 过期行数与删除行数
 */
export async function cleanupExpiredDeviceCodes(
  opts: CleanupDeviceCodesOptions = {},
): Promise<CleanupDeviceCodesResult> {
  const dryRun = opts.dryRun ?? false;
  const url = opts.url ?? process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL 未设置（或经 opts.url 传入）");
  }
  const now = opts.now ?? new Date();

  const sql = postgres(url, { max: 1, onnotice: () => undefined });
  try {
    const counted = await sql<{ count: number }[]>`
      SELECT COUNT(*)::int AS count FROM device_code WHERE expires_at < ${now}
    `;
    const expired = counted[0]?.count ?? 0;
    if (dryRun || expired === 0) return { expired, deleted: 0 };

    const deleted = await sql<{ id: string }[]>`
      DELETE FROM device_code WHERE expires_at < ${now} RETURNING id
    `;
    return { expired, deleted: deleted.length };
  } finally {
    await sql.end();
  }
}

/* CLI 入口：仅在直接执行脚本时运行（import 不触发） */
if (import.meta.main) {
  const { dryRun } = parseArgs(process.argv.slice(2));
  try {
    const result = await cleanupExpiredDeviceCodes({ dryRun });
    console.log(summarizeCleanup(result));
  } catch (error) {
    console.error(
      `❌ device_code 清理失败：${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  }
}
