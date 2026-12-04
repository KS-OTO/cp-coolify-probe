"use client";

import { Fragment, type ReactNode } from "react";
/**
 * 详情抽屉原子（audit / users / notifications 等只读详情共用）。
 *
 * 排版约定（单一来源，避免每个详情页重复发明）：
 * - 字段分组：每组一个 `dl`，字段行是 `label + value` 两列网格；
 * - 长文本 `break-words whitespace-pre-wrap`；ID / Token 类 `break-all` + 等宽；
 * - metadata 等结构化数据用可滚动 `<pre>`（`kind="pre"`，对象自动 JSON 格式化）；
 * - 空值统一占位 `—`（调用方传 `null` 即可，勿传 `"-"`）；
 * - 内容区 `flex-1 overflow-y-auto`，Header / Footer 固定不随内容滚动。
 *
 * 无障碍：标题 + 描述必填（`DrawerTitle` / `DrawerDescription`），关闭按钮为
 * 底部可见按钮（DrawerClose），焦点在关闭后由 Base UI 归还触发元素。
 */

import { cn } from "cn";
import { CopyIcon } from "lucide-react";
import { useIntlayer } from "next-intlayer";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { displayText } from "@/lib/text";

/** 值的展示形态 */
export type DetailValueKind = "text" | "mono" | "pre";

/** 详情字段（泛型行数据 → label + 值） */
export interface DetailField<T> {
  /** 字段标签 */
  label: ReactNode;
  /** 值渲染（返回 null / undefined / 空串即视为空值） */
  render: (item: T) => ReactNode;
  /** 展示形态：普通文本 / 等宽（ID）/ 可滚动 pre（JSON） */
  kind?: DetailValueKind;
  /** 复制按钮取用的纯文本（缺省从 render 的字符串值推断；返回空则不显示复制按钮） */
  copyValue?: (item: T) => string | null | undefined;
}

/** 字段分组（组标题可选） */
export interface DetailGroup<T> {
  /** 分组标题（如「账号信息」） */
  title?: ReactNode;
  /** 组内字段 */
  fields: Array<DetailField<T>>;
}

/** {@link DetailList} 属性 */
export interface DetailListProps<T> {
  /** 字段分组 */
  groups: Array<DetailGroup<T>>;
  /** 当前行（null 不渲染字段） */
  item: T | null;
  /** 空值占位（默认 `—`） */
  emptyText?: string;
}

/**
 * 判断渲染值是否为空：null / undefined / false / 空白字符串。
 *
 * @param value - render 返回值
 * @returns 是否为空
 */
function isEmptyValue(value: ReactNode): boolean {
  if (value === null || value === undefined || value === false) return true;
  return typeof value === "string" && value.trim() === "";
}

/**
 * 把 render 返回值转成可复制的纯文本；React 元素与对象不推断。
 *
 * @param value - render 返回值
 * @returns 纯文本或 null
 */
function toCopyText(value: ReactNode): string | null {
  if (typeof value === "string") return value.trim() === "" ? null : value;
  if (typeof value === "number" || typeof value === "bigint") return displayText(value);
  return null;
}

/**
 * 结构化值（对象 / 数组）格式化为可读 JSON 文本；其他值原样返回。
 *
 * @param value - 渲染值
 * @returns `pre` 内文本
 */
function toPreText(value: ReactNode): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "bigint" || typeof value === "boolean") {
    return displayText(value);
  }
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return displayText(value);
  }
}

/** 写入剪贴板（非安全上下文 / 权限拒绝时返回 false，不抛出） */
async function writeClipboard(text: string): Promise<boolean> {
  const clipboard = typeof navigator === "undefined" ? undefined : navigator.clipboard;
  if (!clipboard?.writeText) return false;
  try {
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** 值形态 → 值容器类名（长文本换行规则单一来源） */
const VALUE_CLASS: Record<DetailValueKind, string> = {
  text: "break-words whitespace-pre-wrap",
  mono: "break-all whitespace-pre-wrap font-mono text-xs",
  pre: "",
};

/**
 * 详情字段清单（label/value 网格 + 空值占位 + 逐字段复制）。
 *
 * @param props - 组件属性
 * @returns 字段分组 JSX
 */
export function DetailList<T>({ groups, item, emptyText = "—" }: DetailListProps<T>): ReactNode {
  const shared = useIntlayer("admin-pages");
  const copyLabel = displayText(shared["admin-pages.copy"]);
  const copiedLabel = displayText(shared["admin-pages.copied"]);
  const copyFailedLabel = displayText(shared["admin-pages.copyFailed"]);

  /** 复制字段值并给出成功 / 失败反馈 */
  const handleCopy = async (text: string) => {
    const ok = await writeClipboard(text);
    if (ok) toast.success(copiedLabel);
    else toast.error(copyFailedLabel);
  };

  if (!item) return null;

  return (
    <div className="space-y-6">
      {groups.map((group) => {
        if (group.fields.length === 0) return null;
        // key 取自分组标题 + 字段标签（同一抽屉内唯一），避免数组索引 key
        const sectionKey = [
          displayText(group.title ?? ""),
          ...group.fields.map((f) => displayText(f.label)),
        ].join("::");
        return (
          <section key={sectionKey} className="space-y-3">
            {group.title ? (
              <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                {group.title}
              </h3>
            ) : null}
            <dl className="grid grid-cols-1 items-start gap-x-4 gap-y-3 text-sm sm:grid-cols-[minmax(5.5rem,8rem)_minmax(0,1fr)]">
              {group.fields.map((field) => {
                const raw = field.render(item);
                const kind = field.kind ?? "text";
                const text = toCopyText(raw);
                const copyText = field.copyValue?.(item) ?? text;
                const labelText = typeof field.label === "string" ? field.label : "";
                return (
                  <Fragment key={displayText(field.label)}>
                    <dt className="text-muted-foreground">{field.label}</dt>
                    <dd className={cn("min-w-0", kind !== "pre" && VALUE_CLASS[kind])}>
                      <div className="flex min-w-0 items-start gap-2">
                        <div className="min-w-0 flex-1">
                          {isEmptyValue(raw) ? (
                            <span className="text-muted-foreground">{emptyText}</span>
                          ) : kind === "pre" ? (
                            <pre className="max-h-56 overflow-auto rounded-md border bg-muted/40 p-2 font-mono text-xs break-all whitespace-pre-wrap">
                              {toPreText(raw)}
                            </pre>
                          ) : (
                            raw
                          )}
                        </div>
                        {copyText ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            className="shrink-0 text-muted-foreground"
                            aria-label={labelText ? `${copyLabel} ${labelText}` : copyLabel}
                            onClick={() => void handleCopy(copyText)}
                          >
                            <CopyIcon aria-hidden="true" />
                          </Button>
                        ) : null}
                      </div>
                    </dd>
                  </Fragment>
                );
              })}
            </dl>
          </section>
        );
      })}
    </div>
  );
}

/** {@link DetailDrawer} 属性 */
export interface DetailDrawerProps<T> {
  /** 开合（受控） */
  open: boolean;
  /** 开合回调 */
  onOpenChange: (open: boolean) => void;
  /** 标题（无障碍必填） */
  title: ReactNode;
  /** 描述（缺省用 admin-pages.detailDescription；务必保留读屏语义） */
  description?: ReactNode;
  /** 字段分组 */
  groups: Array<DetailGroup<T>>;
  /** 当前行（null 时抽屉内不渲染字段） */
  item: T | null;
  /** 空值占位（默认 `—`） */
  emptyText?: string;
  /** 底部附加操作（关闭按钮固定在最后） */
  footer?: ReactNode;
  /** 滑出方向（默认右侧） */
  swipeDirection?: "up" | "right" | "down" | "left";
}

/**
 * 只读详情抽屉：右侧滑出、Header/Footer 固定、内容区独立滚动。
 *
 * @param props - 组件属性
 * @returns 详情抽屉 JSX
 */
export function DetailDrawer<T>({
  open,
  onOpenChange,
  title,
  description,
  groups,
  item,
  emptyText = "—",
  footer,
  swipeDirection = "right",
}: DetailDrawerProps<T>): ReactNode {
  const shared = useIntlayer("admin-pages");
  const closeLabel = displayText(shared["admin-pages.close"]);
  const defaultDescription = displayText(shared["admin-pages.detailDescription"]);

  return (
    <Drawer open={open} onOpenChange={onOpenChange} swipeDirection={swipeDirection}>
      <DrawerContent className="w-full sm:w-[28rem]">
        <DrawerHeader>
          <DrawerTitle>{title}</DrawerTitle>
          <DrawerDescription>{description ?? defaultDescription}</DrawerDescription>
        </DrawerHeader>
        <div className="min-w-0 flex-1 overflow-y-auto overscroll-contain p-4">
          <DetailList groups={groups} item={item} emptyText={emptyText} />
        </div>
        <DrawerFooter>
          {footer}
          <DrawerClose render={<Button variant="outline" className="w-full" />}>
            {closeLabel}
          </DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
