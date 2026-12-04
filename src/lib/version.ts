/**
 * 版本号唯一读取点（SSoT）
 *
 * @remarks
 * `@see docs/requirements/version-management.md`
 *
 * 版本号唯一来源为仓库根 `version.json`（由 CI 发布流程递增并同步
 * `package.json#version`）；本模块是**唯一**允许读取该来源的地方：
 * 任何其他模块需要版本号时经 `APP_VERSION` / `getVersionInfo()` 获取，
 * 禁止自行读取 `package.json` 或硬编码版本字面量（消除版本漂移）。
 *
 * 提交短 SHA 与构建时间属构建元数据（非版本号），经环境变量注入：
 * `APP_COMMIT_SHA` / `APP_BUILD_TIME`（未配置或为空串时为 null）。
 */
import versionJson from "../../version.json";

/** 应用版本（构建期常量，形如 `1.2.3`；纯数值，无 `v` 前缀） */
export const APP_VERSION: string = versionJson.version;

/** 版本与构建元信息 */
export interface VersionInfo {
  /** 应用版本（来自 version.json） */
  version: string;
  /** 构建提交短 SHA（APP_COMMIT_SHA 注入；未配置为 null） */
  commitSha: string | null;
  /** 构建时间（APP_BUILD_TIME 注入，ISO 8601；未配置为 null） */
  buildTime: string | null;
  /** 运行环境（NODE_ENV） */
  environment: string;
  /** 运行时长（秒） */
  uptime: number;
}

/**
 * 读取可选环境变量（空串视为未配置）。
 *
 * @param name - 环境变量名
 * @returns 变量值；未配置或空串时为 null
 */
function readOptionalEnv(name: string): string | null {
  const value = process.env[name];
  return value === undefined || value.length === 0 ? null : value;
}

/**
 * 获取当前运行实例的版本与构建元信息。
 *
 * @remarks
 * 提交 SHA / 构建时间在**调用期**读取环境变量（而非模块求值期），
 * 便于部署注入与测试隔离；版本号始终取自 version.json。
 *
 * @returns 版本与构建元信息
 */
export function getVersionInfo(): VersionInfo {
  return {
    version: APP_VERSION,
    commitSha: readOptionalEnv("APP_COMMIT_SHA"),
    buildTime: readOptionalEnv("APP_BUILD_TIME"),
    environment: process.env.NODE_ENV ?? "development",
    uptime: Math.floor(process.uptime()),
  };
}
