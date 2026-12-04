/**
 * 规则数据配额常量与判定（issue #110，D-1 决策）。
 *
 * 运营数值属内部层（business-layering §2 问 2）；
 * 后续接运营配置时仅改本文件。
 */

/** 单用户文件数上限 */
export const RULE_DATA_MAX_FILES = 10;

/** 单文件字节上限（5MB，与存储通道对齐） */
export const RULE_DATA_MAX_BYTES = 5 * 1024 * 1024;

/** 单文件行数上限 */
export const RULE_DATA_MAX_LINES = 10_000;

/** 单行字节上限（64KB，防解析 DoS） */
export const RULE_DATA_MAX_LINE_BYTES = 64 * 1024;

/** JSON 最大嵌套深度（防解析 DoS） */
export const RULE_DATA_MAX_DEPTH = 64;

/** 每用户写操作限流：6 次/分钟（对齐上传通道节流口径） */
export const RULE_DATA_WRITE_RATE_LIMIT = 6;

/** 写操作限流窗口（毫秒） */
export const RULE_DATA_WRITE_WINDOW_MS = 60_000;

/** /api/v1 读端点 per-token 限流：100 次/分钟（Phase 7，sub + device 维度） */
export const RULE_DATA_READ_RATE_LIMIT = 100;

/** 读端点限流窗口（毫秒） */
export const RULE_DATA_READ_WINDOW_MS = 60_000;

/** 下载预签名 URL 有效期（秒） */
export const RULE_DATA_DOWNLOAD_TTL_SECONDS = 300;

/** 配额视图（App 展示剩余额度） */
export interface RuleDataQuotaView {
  used: number;
  max: number;
}
