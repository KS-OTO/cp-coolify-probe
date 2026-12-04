import process from "node:process";

/**
 * Knip 死代码门禁：未使用的导出 / 导出类型 / 文件 / 依赖一律阻断。
 *
 * @remarks
 * - 仅在未设置 `DATABASE_URL` 时注入占位串；knip 只解析配置，不建立连接。
 * - 2026-11-30 起去掉 `--no-exit-code`：此前只出报告、永不失败，等于无门禁。
 *   清理完存量（7 个未用导出 + 21 个未用类型）后才切换为硬门禁。
 * - 误报治理：在 `knip.json` 的 `ignore` / `ignoreExportsUsedInFile` 窄域处理，
 *   禁止用 `--no-exit-code` 或整目录 ignore 掩盖真问题。
 */
process.env.DATABASE_URL ??= "postgres://knip:knip@127.0.0.1:5432/knip";

const proc = Bun.spawn(["bunx", "knip", "--no-progress"], {
  cwd: process.cwd(),
  stdout: "inherit",
  stderr: "inherit",
});
process.exit(await proc.exited);
