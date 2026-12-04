"use client";

import { useEffect, useId, useState } from "react";

import {
  ThemePreviewDark,
  ThemePreviewLight,
  ThemePreviewSystem,
  useAuthPlugin,
} from "@better-auth-ui/react";
import { cn } from "cn";
import { Monitor, Moon, Sun } from "lucide-react";

import { Card, CardContent } from "@/components/ui/card";
import { Field, FieldContent, FieldLabel, FieldTitle } from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { themePlugin } from "@/lib/auth/theme-plugin";

export type AppearanceProps = {
  className?: string | undefined;
};

/**
 * Renders a theme selector card with visual theme previews.
 *
 * Displays a card containing radio buttons for selecting between system, light,
 * and dark themes. Each option shows a visual preview of the theme.
 *
 * 定制点（相对上游 @better-auth-ui 1.7.32 registry 复制件，缺陷 A-82）：
 * - 上游使用固定 `id="system|light|dark"`，同页出现两个实例时产生重复 DOM id，
 *   label[for] 互相抢占指向。
 * - 本实现以 React `useId()` 为前缀生成实例唯一 id，其余结构/文案/useTheme
 *   通道与上游一致；可回归上游时优先采用等价修复。
 *
 * @param className - Optional additional CSS class names for the card container.
 * @returns A JSX element containing the theme selector card.
 */
export function Appearance({ className }: AppearanceProps) {
  const { useTheme, localization } = useAuthPlugin(themePlugin);
  const { theme, setTheme, themes = [] } = useTheme();

  // 实例前缀：保证同页多实例 radio id 唯一（A-82）
  const baseId = useId();
  const optionId = (value: string) => `${baseId}-${value}`;

  const [isMounted, setIsMounted] = useState(false);
  useEffect(() => setIsMounted(true), []);

  const selectedTheme = isMounted ? theme : "";

  return (
    <div>
      <h2 className="text-sm font-semibold mb-3">{localization.appearance}</h2>

      <Card className={cn(className)}>
        <CardContent>
          <Field>
            <FieldLabel>{localization.theme}</FieldLabel>

            <RadioGroup
              {...(selectedTheme !== undefined ? { value: selectedTheme } : {})}
              onValueChange={setTheme}
              className="grid gap-3 grid-cols-2 sm:grid-cols-3"
              disabled={!isMounted || !theme}
            >
              {themes.includes("system") && (
                <FieldLabel htmlFor={optionId("system")}>
                  <Field orientation="horizontal">
                    <FieldContent className="gap-2">
                      <div className="flex items-center gap-2 justify-between">
                        <FieldTitle>
                          <Monitor className="size-4 text-muted-foreground" />

                          {localization.system}
                        </FieldTitle>

                        <RadioGroupItem value="system" id={optionId("system")} />
                      </div>

                      <ThemePreviewSystem className="w-full" />
                    </FieldContent>
                  </Field>
                </FieldLabel>
              )}

              {themes.includes("light") && (
                <FieldLabel htmlFor={optionId("light")}>
                  <Field orientation="horizontal">
                    <FieldContent className="gap-2">
                      <div className="flex items-center gap-2 justify-between">
                        <FieldTitle>
                          <Sun className="size-4 text-muted-foreground" />

                          {localization.light}
                        </FieldTitle>

                        <RadioGroupItem value="light" id={optionId("light")} />
                      </div>

                      <ThemePreviewLight className="w-full" />
                    </FieldContent>
                  </Field>
                </FieldLabel>
              )}

              {themes.includes("dark") && (
                <FieldLabel htmlFor={optionId("dark")}>
                  <Field orientation="horizontal">
                    <FieldContent className="gap-2">
                      <div className="flex items-center gap-2 justify-between">
                        <FieldTitle>
                          <Moon className="size-4 text-muted-foreground" />

                          {localization.dark}
                        </FieldTitle>

                        <RadioGroupItem value="dark" id={optionId("dark")} />
                      </div>

                      <ThemePreviewDark className="w-full" />
                    </FieldContent>
                  </Field>
                </FieldLabel>
              )}
            </RadioGroup>
          </Field>
        </CardContent>
      </Card>
    </div>
  );
}
