"use client";

import { useAuthPlugin } from "@better-auth-ui/react";
import { Monitor, Moon, PaletteIcon, Sun } from "lucide-react";

import {
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@/components/ui/dropdown-menu";
import { themePlugin } from "@/lib/auth/theme-plugin";

/** 主题值 → 图标/i18n 文案映射（上游仅内置 system/light/dark 三档） */
const THEME_ITEMS = [
  { value: "system", label: "system", Icon: Monitor },
  { value: "light", label: "light", Icon: Sun },
  { value: "dark", label: "dark", Icon: Moon },
] as const;

/**
 * Theme toggle entry used inside `UserButton`（theme 插件 `userMenuItems` 槽位）。
 *
 * 定制点（相对上游 @better-auth-ui 1.7.32 registry 复制件）：
 * - 上游把 Tabs/TabsTrigger（tablist 语义）嵌进单个 DropdownMenuItem
 *   （menuitem 语义），并靠手工焦点委派/上下键逃逸补丁维持键盘可达性；
 *   menu 与 tablist 焦点模型混用违反 WAI-ARIA 菜单模式（缺陷 A-82）。
 * - 本实现改用官方 `DropdownMenuRadioGroup` + `DropdownMenuRadioItem`
 *   （menuitemradio 原生进入菜单 roving focus 组），删除全部手工补丁；
 *   `onSelect` 阻止默认以保留「选择主题不收起菜单」的上游交互
 *   （Radix RadioItem 在 defaultPrevented 后仍回写 onValueChange）。
 * - 保留上游 i18n 文案（theme/system/light/dark）与 `useTheme` 通道。
 * - 上游版本：@better-auth-ui 1.7.32；无法回归上游（registry 复制件，
 *   上游 dist 不携带该组件源码）。
 *
 * Callers are responsible for ensuring theming is configured before
 * rendering this component.
 */
export function ThemeToggleItem() {
  const { useTheme, localization } = useAuthPlugin(themePlugin);
  const { theme, setTheme, themes = [] } = useTheme();

  return (
    <>
      <DropdownMenuLabel className="flex items-center">
        <PaletteIcon className="size-4 text-muted-foreground mr-2" />
        {localization.theme}
      </DropdownMenuLabel>

      {/* theme 未配置时不传 value（非受控）：无选中项但点击仍回写 setTheme */}
      <DropdownMenuRadioGroup
        {...(theme !== undefined ? { value: theme } : {})}
        onValueChange={setTheme}
      >
        {THEME_ITEMS.filter((item) => themes.includes(item.value)).map(({ value, label, Icon }) => (
          <DropdownMenuRadioItem
            key={value}
            value={value}
            onSelect={(event) => event.preventDefault()}
          >
            <Icon className="text-muted-foreground" />
            {localization[label]}
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
    </>
  );
}
