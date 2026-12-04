import type { ReactNode } from "react";

import { cn } from "cn";

import { Button } from "@/components/ui/button";

/** 编辑器工具栏按钮（轻量包裹，统一 active 态样式） */
export function ToolbarButton({
  onClick,
  active,
  label,
  children,
}: {
  onClick: () => void;
  /** 是否激活（选中态高亮） */
  active?: boolean;
  /** 无障碍标签 */
  label: string;
  children: ReactNode;
}) {
  return (
    <Button
      type="button"
      variant={active ? "secondary" : "ghost"}
      size="sm"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn("size-8 p-0")}
    >
      {children}
    </Button>
  );
}
