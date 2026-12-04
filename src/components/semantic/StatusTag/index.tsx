"use client";

import { cn } from "cn";
import type { LucideIcon } from "lucide-react";
import { CheckCircle2, CircleSlash, Clock3, LoaderCircle, XCircle } from "lucide-react";
import { useIntlayer } from "next-intlayer";

import { Badge } from "@/components/ui/badge";
import { jsonObject } from "@/lib/json";
import { displayText } from "@/lib/text";

/**
 * 业务状态类型枚举。
 *
 * - `running`: 运行中（蓝色）
 * - `error`: 异常（红色）
 * - `disabled`: 停用（灰色）
 * - `pending`: 待处理（琥珀色）
 * - `success`: 成功（绿色）
 */
export type StatusType = "running" | "error" | "disabled" | "pending" | "success";

/**
 * StatusTag 字典文案覆盖（semantic 命名空间）。
 *
 * 以状态为 key 覆盖对应默认文本；优先级低于 `text` prop，高于 semantic 字典默认值。
 */
export interface StatusTagTexts {
  /** 按状态覆盖默认文本 */
  text?: Partial<Record<StatusType, string>>;
}

/**
 * StatusTag 组件属性。
 */
export interface StatusTagProps {
  /** 业务状态类型，决定颜色和图标 */
  status: StatusType;
  /** 自定义显示文本，为空时使用默认映射文本 */
  text?: string;
  /** 字典文案覆盖 */
  texts?: StatusTagTexts;
}

/** 状态 → Badge 样式类/图标/默认文本字典 key 映射表（shadcn 语义类，三端统一） */
const STATUS_CONFIG: Record<StatusType, { className: string; icon: LucideIcon; textKey: string }> =
  {
    running: {
      className: "bg-info/10 text-info",
      icon: LoaderCircle,
      textKey: "semantic.statusRunning",
    },
    error: {
      className: "bg-destructive/10 text-destructive",
      icon: XCircle,
      textKey: "semantic.statusError",
    },
    disabled: {
      className: "bg-muted text-muted-foreground",
      icon: CircleSlash,
      textKey: "semantic.statusDisabled",
    },
    pending: {
      className: "bg-warning/10 text-warning",
      icon: Clock3,
      textKey: "semantic.statusPending",
    },
    success: {
      className: "bg-success/10 text-success",
      icon: CheckCircle2,
      textKey: "semantic.statusSuccess",
    },
  };

/**
 * 状态标签组件（shadcn Badge 语义组件）。
 *
 * 根据 `status` 属性自动映射 Badge 配色与图标，覆盖进行中、失败、已禁用、
 * 待处理、成功五种常见业务状态。默认文本来自 semantic 字典；可用 `text` prop
 * 或 `texts` 覆盖。未知 status 回退为 disabled 样式。
 *
 * @param props - 组件属性
 * @returns shadcn Badge 元素
 *
 * @example
 * ```tsx
 * <StatusTag status="success" />
 * <StatusTag status="error" text="失败" />
 * <StatusTag status="success" texts={{ text: { success: "Active" } }} />
 * ```
 */
export default function StatusTag({ status, text, texts }: StatusTagProps) {
  const semantic = useIntlayer("semantic");
  const config = STATUS_CONFIG[status] ?? STATUS_CONFIG.disabled;
  const Icon = config.icon;
  return (
    <Badge variant="outline" className={cn("gap-1 font-normal", config.className)}>
      <Icon className="size-3" aria-hidden="true" />
      {text ?? texts?.text?.[status] ?? displayText(jsonObject(semantic)?.[config.textKey])}
    </Badge>
  );
}
