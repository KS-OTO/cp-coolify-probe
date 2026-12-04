/**
 * 系统设置分组字段表（A09 三组独立表单）。
 *
 * - `GROUP_FIELDS`：每组表单字段白名单，页面按组做脏检查与载荷裁剪，
 *   未改动组不提交、提交内容不夹带其它组字段
 * - `isGroupDirty`：与最近一次成功保存的基线比较（数组按元素顺序比较）
 * - `pickGroup`：裁出本组载荷（组 action 只接收本组字段）
 */
import type { SubmitEventHandler } from "react";

import type { SystemSettingsForm, SystemSettingsGroup } from "@/actions/system-settings";
import { asRecord } from "@/lib/json";

/** 设置分组标识（与 Server Action 的 group 审计元数据同一来源） */
export type { SystemSettingsGroup };

/** 每组表单字段（顺序即页面渲染顺序） */
export const GROUP_FIELDS = {
  site: ["siteName", "siteDescription", "siteUrl", "siteLogo"],
  security: [
    "securityTwoFactorRequired",
    "securitySessionTimeoutMinutes",
    "securitySessionUpdateAgeMinutes",
    "securitySessionFreshMinutes",
    "securityMaxLoginAttempts",
    "securityLoginWindowMinutes",
    "securityPasswordMinLength",
    "securityPasswordMaxLength",
    "securityPasswordBreachCheck",
    "securityRequireEmailVerification",
    "securityAllowChangeEmail",
    "securityAllowDeleteAccount",
    "securityTwoFactorEmailOtpEnabled",
    "securityTwoFactorTrustedDeviceDays",
    "securityTwoFactorLockoutAttempts",
    "securityTwoFactorLockoutMinutes",
    "securityTwoFactorBackupCodes",
    "securityTwoFactorAllowPasswordless",
    "allowRegistration",
    "registrationIdentifier",
    "loginMethods",
    "securityCaptchaEnabled",
    "securityCaptchaProvider",
    "securityCaptchaSiteKey",
    "securityCaptchaSecret",
    "securityCaptchaSecretConfigured",
    "securityCaptchaEndpoints",
  ],
} as const satisfies Record<SystemSettingsGroup, readonly (keyof SystemSettingsForm)[]>;

/** 某组表单值的结构化形状 */
export type GroupFormValues<G extends SystemSettingsGroup> = Pick<
  SystemSettingsForm,
  (typeof GROUP_FIELDS)[G][number]
>;

/** 字段值比较（数组逐元素比较；其余严格相等） */
function sameFieldValue(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => item === b[index]);
  }
  return a === b;
}

/**
 * 判断某组是否相对基线有改动。
 *
 * @param group - 设置分组
 * @param values - 当前表单值
 * @param baseline - 最近一次加载/保存成功的基线值
 * @returns 该组任一字段变化即为 true
 */
export function isGroupDirty(
  group: SystemSettingsGroup,
  values: SystemSettingsForm,
  baseline: SystemSettingsForm,
): boolean {
  const fields: readonly (keyof SystemSettingsForm)[] = GROUP_FIELDS[group];
  return fields.some((field) => !sameFieldValue(values[field], baseline[field]));
}

/**
 * 裁出某组载荷（副本，避免页面状态被下游修改）。
 *
 * @param group - 设置分组
 * @param values - 全量表单值
 * @returns 只含该组字段的对象
 */
export function pickGroup<G extends SystemSettingsGroup>(
  group: G,
  values: SystemSettingsForm,
): GroupFormValues<G> {
  const picked: Record<string, unknown> = {};
  const fields: readonly (keyof SystemSettingsForm)[] = GROUP_FIELDS[group];
  for (const field of fields) {
    Object.assign(picked, { [field]: values[field] });
  }
  return asRecord<GroupFormValues<G>>(picked);
}

/** 分组表单组件共享属性（三组独立表单同一形状） */
export interface SettingsGroupFormProps<T> {
  /** 本组当前值 */
  values: T;
  /** 表单尚未加载完成（字段禁用） */
  disabled: boolean;
  /** 本组提交中（按钮 pending + 禁用） */
  pending: boolean;
  /** 本组相对基线是否有改动（无改动不可提交） */
  dirty: boolean;
  /** 本组错误消息（仅本组展示） */
  error: string | null;
  /** 提交回调 */
  onSubmit: SubmitEventHandler<HTMLFormElement>;
  /** 单字段写回（只覆盖补丁里的字段） */
  onChange: (patch: Partial<T>) => void;
}
