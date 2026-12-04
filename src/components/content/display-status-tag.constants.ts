/** 派生展示状态 */
export type DisplayStatus = "inactive" | "upcoming" | "active" | "expired";

/** 状态 → Badge 语义色（暗黑模式自适应） */
export const STATUS_CLASS: Record<DisplayStatus, string> = {
  active: "bg-success/15 text-success",
  upcoming: "bg-warning/15 text-warning",
  expired: "bg-muted text-muted-foreground",
  inactive: "bg-destructive/10 text-destructive",
};

/** 状态标签文案（页面字典注入，保持组件无字典依赖） */
export const DISPLAY_STATUS_LABEL: Record<DisplayStatus, string> = {
  active: "展示中",
  upcoming: "未开始",
  expired: "已结束",
  inactive: "已停用",
};
