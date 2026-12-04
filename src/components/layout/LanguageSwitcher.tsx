"use client";

import { useTransition } from "react";

import { cn } from "cn";
import { Languages, Loader2 } from "lucide-react";
import { useIntlayer, useLocale } from "next-intlayer";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/** 语言自名映射（目标语言自己的名字，不随 UI 语言变化；字典 key 见 layout.content.ts） */
const LOCALE_NAME_KEYS: Record<string, "language.zhCN" | "language.zhHK" | "language.en"> = {
  "zh-CN": "language.zhCN",
  "zh-HK": "language.zhHK",
  en: "language.en",
};

/**
 * 语言切换按钮（shadcn 版本，官方推荐模式）。
 *
 * - `useLocale`（next-intlayer）：`onChange` 默认 `"replace"`——切换后浏览器
 *   后退键不会离开当前语言（`setLocale` 内部用 `getLocalizedUrl` + router.replace）
 * - 语言显示名走 layout 字典静态映射（不用 intlayer `getLocaleName`：其底层
 *   Intl.DisplayNames 依赖运行时 ICU 数据，SSR（Bun）与客户端（Chromium）返回
 *   不同名称导致 hydration mismatch——日志「中文（中國香港特別行政區）」vs
 *   「中文（香港特別行政區）」）
 * - 切换同时写入 `INTLAYER_LOCALE` cookie，代理下次按 cookie 检测
 *
 * @param props - 组件属性
 * @param props.compact - 紧凑模式（仅图标，用于折叠侧边栏）
 * @returns 语言切换下拉按钮
 */
export default function LanguageSwitcher({ compact = false }: { compact?: boolean }) {
  const { locale, availableLocales, setLocale } = useLocale();
  const layout = useIntlayer("layout");
  // P2 体验审查：切换经 useTransition 包装——慢路由期间加载态 + 防重复点击
  const [isPending, startTransition] = useTransition();

  const localeName = (loc: string): string => {
    const key = LOCALE_NAME_KEYS[loc];
    return key ? (layout[key] ?? loc) : loc;
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size={compact ? "icon" : "default"}
          className={cn("gap-2", compact && "size-9")}
          aria-label={layout["layout.language.switch"].value}
          disabled={isPending}
        >
          {isPending ? (
            <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" />
          ) : (
            <Languages className="size-4" aria-hidden="true" />
          )}
          {!compact ? <span>{localeName(locale)}</span> : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {availableLocales.map((loc) => (
          <DropdownMenuItem
            key={loc}
            disabled={isPending}
            onClick={() => startTransition(() => setLocale(loc))}
            className={cn(loc === locale && "bg-accent text-accent-foreground")}
          >
            {localeName(loc)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
