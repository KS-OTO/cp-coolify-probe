/**
 * 审计日志徽章配色单一来源（操作类型 / 状态）。
 *
 * 列定义与详情抽屉共用，避免两处配色漂移。
 */

/** 操作日志行状态 */
export type OperationLogStatus = "success" | "error";

/** 动作 → Badge 配色（新词表按 `.action` 后缀命中，历史 CRUD 整值命中） */
const ACTION_BADGE_CLASS: Record<string, string> = {
  CREATE: "bg-success/10 text-success",
  UPDATE: "bg-info/10 text-info",
  DELETE: "bg-destructive/10 text-destructive",
  LOGIN: "bg-purple-500/10 text-purple-700 dark:text-purple-400",
  LOGOUT: "bg-muted text-muted-foreground",
  REVOKE: "bg-warning/10 text-warning",
  create: "bg-success/10 text-success",
  update: "bg-info/10 text-info",
  delete: "bg-destructive/10 text-destructive",
  login: "bg-purple-500/10 text-purple-700 dark:text-purple-400",
  logout: "bg-muted text-muted-foreground",
  revoke: "bg-warning/10 text-warning",
};

const FALLBACK_BADGE_CLASS = "bg-muted text-muted-foreground";

/**
 * 操作类型 → Badge 配色（`user.update` 取后缀 update；未知回退中性）。
 *
 * @param operationType - 操作类型词表值
 * @returns Tailwind 类名
 */
export function badgeClassFor(operationType: string): string {
  const action = operationType.includes(".")
    ? operationType.slice(operationType.lastIndexOf(".") + 1)
    : operationType;
  return ACTION_BADGE_CLASS[operationType] ?? ACTION_BADGE_CLASS[action] ?? FALLBACK_BADGE_CLASS;
}

/** 状态 Badge 配色（error 行必须一眼可见） */
const STATUS_BADGE_CLASS: Record<OperationLogStatus, string> = {
  success: "bg-success/10 text-success",
  error: "bg-destructive/10 text-destructive",
};

/**
 * 操作日志状态 → Badge 配色。
 *
 * @param status - 行状态
 * @returns Tailwind 类名
 */
export function operationStatusClass(status: OperationLogStatus): string {
  return STATUS_BADGE_CLASS[status];
}
