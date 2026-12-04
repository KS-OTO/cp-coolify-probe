"use client";

import { useEffect, useRef, useState } from "react";

import { X } from "lucide-react";
import { useIntlayer } from "next-intlayer";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * 用户筛选输入框（#125：替代「前 100 位用户」下拉）。
 *
 * 审计页的筛选对象是无界用户集合——下拉最多覆盖前 100 位，规模增长后不可用；
 * 自由输入 + 服务端 userId 精确匹配不随规模退化。设计约定：
 * **筛选器的选项集合无界时必须用输入框，有界枚举才用下拉**。
 *
 * - 受控输入 + 防抖提交（debounceMs 可注入，测试传 0）
 * - 非空时显示清空按钮（一键回到「全部」）
 * - 外部 value 重置时同步输入框，防抖等待期内的打字不被旧值回写覆盖
 *
 * @param props - 组件属性
 * @returns 用户筛选输入框
 */
export function UserFilterInput({
  value,
  onChange,
  placeholder,
  id,
  debounceMs = 300,
}: {
  /** 当前筛选值（"" = 全部） */
  value: string;
  /** 防抖后的提交回调 */
  onChange: (value: string) => void;
  /** 占位文案（同时作为无障碍名，由 UserFilterField 的 Label 关联） */
  placeholder?: string;
  /** 输入框 id（Label htmlFor 关联，E2E 依赖） */
  id?: string;
  /** 防抖毫秒（默认 300；测试传 0） */
  debounceMs?: number;
}) {
  const shared = useIntlayer("admin-pages");
  const [draft, setDraft] = useState(value);
  /** 最近一次已提交值——区分「外部重置」与「防抖提交回写」 */
  const committedRef = useRef(value);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 外部 value 变化（父级重置）时同步输入框；防抖等待期内的打字不被旧值覆盖
  useEffect(() => {
    if (value !== committedRef.current) {
      committedRef.current = value;
      setDraft(value);
    }
  }, [value]);

  // 卸载清理挂起的防抖提交（外部系统同步——effect 合法用途）
  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  /** 输入/清空统一入口：立即回写草稿，防抖提交 */
  const handle = (next: string) => {
    setDraft(next);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      committedRef.current = next;
      onChange(next);
    }, debounceMs);
  };

  return (
    <div className="flex items-center gap-1.5">
      <Input
        id={id}
        value={draft}
        placeholder={placeholder}
        onChange={(e) => handle(e.target.value)}
        autoComplete="off"
        spellCheck={false}
      />
      {/* #125：一键清空回「全部」；invisible 占位防布局跳动，visibility:hidden 不可点击 */}
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className={draft ? "size-8 shrink-0" : "invisible size-8 shrink-0"}
        aria-label={String(shared["admin-pages.clearFilter"])}
        onClick={() => handle("")}
      >
        <X className="size-3.5" aria-hidden="true" />
      </Button>
    </div>
  );
}
