import { cn } from "cn";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

/** alert 公告变体（shadcn Alert variant 映射） */
export type AlertNoticeVariant = "info" | "warning" | "error" | "success";

/**
 * alert 形态公告渲染（shadcn Alert，纯文本无 HTML）。
 *
 * 用户故事：US-07/12（alert 公告展示）。
 *
 * - content 为纯文本（无富文本注入面，§6.4 三级防线）
 */
const VARIANT_CLASS: Record<AlertNoticeVariant, string> = {
  info: "border-blue-500/30 bg-blue-500/5",
  warning: "border-amber-500/30 bg-amber-500/5",
  error: "border-destructive/30 bg-destructive/5",
  success: "border-emerald-500/30 bg-emerald-500/5",
};

export function AlertNotice({
  title,
  content,
  variant = "info",
}: {
  title: string;
  content: string;
  variant?: AlertNoticeVariant;
}) {
  return (
    <Alert className={cn(VARIANT_CLASS[variant])}>
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="whitespace-pre-line">{content}</AlertDescription>
    </Alert>
  );
}
