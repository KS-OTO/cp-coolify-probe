import { cn } from "cn";

import { Badge } from "@/components/ui/badge";

import {
  DISPLAY_STATUS_LABEL,
  STATUS_CLASS,
  type DisplayStatus,
} from "./display-status-tag.constants";

export type { DisplayStatus } from "./display-status-tag.constants";

/**
 * 内容物派生状态标签（Banner/公告列表共用）。
 *
 * 用户故事：US-01/06（状态一目了然）。
 */
export function DisplayStatusTag({
  status,
  label,
}: {
  status: DisplayStatus;
  /** 自定义文案（多语言由页面字典传入） */
  label?: string;
}) {
  return (
    <Badge variant="outline" className={cn("font-normal", STATUS_CLASS[status])}>
      {label ?? DISPLAY_STATUS_LABEL[status]}
    </Badge>
  );
}
