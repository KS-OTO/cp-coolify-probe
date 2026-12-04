"use client";

import { useIntlayer } from "next-intlayer";

import { Button } from "@/components/ui/button";

import type { SystemSettingsGroup } from "./settings-groups";

/** 分组表单页脚属性（错误提示 + 保存按钮） */
export interface SettingsFormFooterProps {
  /** 设置分组（决定按钮/错误提示的 testid） */
  group: SystemSettingsGroup;
  /** 本组提交中 */
  pending: boolean;
  /** 本组有改动（无改动不可提交） */
  dirty: boolean;
  /** 表单尚未加载完成 */
  disabled: boolean;
  /** 本组错误消息（仅本组展示） */
  error: string | null;
}

/**
 * 分组表单页脚：本组错误提示 + 本组保存按钮。
 *
 * 未改动时按钮禁用并拦截提交，保证「未改动组不提交」；幂等展示仅本组状态，
 * 一组失败不影响其它组的输入与按钮。
 *
 * @param props - 分组、pending/dirty 状态与错误消息
 * @returns 页脚 JSX
 */
export function SettingsFormFooter({
  group,
  pending,
  dirty,
  disabled,
  error,
}: SettingsFormFooterProps) {
  const content = useIntlayer("admin-system");
  return (
    <div className="flex flex-col gap-2">
      {error ? (
        <p
          role="alert"
          data-testid={`settings-error-${group}`}
          className="text-destructive text-sm"
        >
          {error}
        </p>
      ) : null}
      <div className="flex justify-end">
        <Button
          type="submit"
          data-testid={`settings-save-${group}`}
          disabled={disabled || pending || !dirty}
        >
          {pending ? content.saving : content.save}
        </Button>
      </div>
    </div>
  );
}
