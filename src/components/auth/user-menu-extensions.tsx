"use client";

import { useTransition } from "react";

import { Check, Languages, Loader2 } from "lucide-react";
import { useIntlayer, useLocale } from "next-intlayer";

import {
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";

/** 语言自名映射（与 LanguageSwitcher 同源，字典 key 见 layout.content.ts） */
const LOCALE_NAME_KEYS: Record<string, "language.zhCN" | "language.zhHK" | "language.en"> = {
  "zh-CN": "language.zhCN",
  "zh-HK": "language.zhHK",
  en: "language.en",
};

/**
 * 语言切换子菜单项（用户菜单扩展，官方 UserButton `links` 的 ReactElement 注入物）。
 *
 * 设计目标（防 better-auth-ui 升级冲突）：
 * - **不 fork 官方 UserButton**——通过官方 `links?: (UserButtonLink | ReactElement)[]`
 *   机制注入（本项目 UserButtonProps 与官方一致）
 * - 菜单结构用 shadcn `DropdownMenuSub`（官方组件，submenu 语义）
 * - 扩展点收敛在本文件：未来追加用户菜单自定义项（通知/偏好等）在此集中维护；
 *   better-auth-ui 升级时若 `links` 类型变化，只需调整本文件注入方式
 *
 * @returns 语言子菜单元素（渲染在用户菜单内）
 */
export function LanguageSubMenuItem() {
  const { locale, availableLocales, setLocale } = useLocale();
  const layout = useIntlayer("layout");
  // P2 体验审查：语言切换经 useTransition 包装——慢路由期间显示加载态并
  // 防重复点击（切换后 locale 路由重载可达数秒）
  const [isPending, startTransition] = useTransition();

  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger disabled={isPending}>
        {isPending ? (
          <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" />
        ) : (
          <Languages aria-hidden="true" />
        )}
        <span>{layout["layout.language.switch"]}</span>
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        {availableLocales.map((loc) => {
          const nameKey = LOCALE_NAME_KEYS[loc];
          const name = nameKey ? ((layout[nameKey] as string | undefined) ?? loc) : loc;
          return (
            <DropdownMenuItem
              key={loc}
              disabled={isPending}
              onClick={() => startTransition(() => setLocale(loc))}
            >
              <span className="flex w-full items-center justify-between gap-4">
                {name}
                {loc === locale ? <Check className="size-4" aria-hidden="true" /> : null}
              </span>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

/**
 * 用户菜单扩展清单（官方 UserButton `links` 注入物；可扩展点）。
 *
 * 消费方：官方 UserButton（PublicHeader 等）经 `links` prop 注入；
 * 自研 NavUser（sidebar-08 用户卡）直接渲染同元素。
 *
 * @returns 扩展菜单元素数组（React 元素，官方 links 类型兼容）
 */
export function buildUserMenuExtensions(): React.ReactElement[] {
  return [<LanguageSubMenuItem key="language-switcher" />];
}
