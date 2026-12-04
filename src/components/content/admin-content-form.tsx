"use client";

/**
 * 内容运营表单原语：Sheet 外壳、标题字段、消费范围 / 时间窗 / 启停字段组与保存进行态。
 *
 * 由 `admin-content-atoms` 再导出（对外导入路径不变）；拆分只为控制单文件体积。
 */
import { useCallback, useState } from "react";
import type { ReactNode } from "react";

import { useIntlayer } from "next-intlayer";

import {
  ConsumptionScopeFields,
  type ConsumptionScopeValue,
} from "@/components/content/consumption-scope-fields";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { nowLocalInputValue } from "@/lib/content/date-input";
import { displayText } from "@/lib/text";

import type { RoleOption } from "./admin-content-atoms";

/** 表单保存进行态 */
export interface ContentFormSaveState {
  /** 保存进行中 */
  saving: boolean;
  /** 执行保存任务（自动维护进行态，异常同样复位） */
  save: (task: () => Promise<unknown>) => Promise<void>;
}

/**
 * 内容表单保存进行态：保存期间按钮进入禁态，任务异常同样复位（避免永久 pending）。
 *
 * @returns 进行态与执行器
 */
export function useContentFormSave(): ContentFormSaveState {
  const [saving, setSaving] = useState(false);
  const save = useCallback(async (task: () => Promise<unknown>) => {
    setSaving(true);
    try {
      await task();
    } finally {
      setSaving(false);
    }
  }, []);
  return { saving, save };
}

/** 内容表单 Sheet 属性 */
export interface ContentFormSheetProps {
  /** 是否打开（受控） */
  open: boolean;
  /** 打开状态变更 */
  onOpenChange: (open: boolean) => void;
  /** 标题（新增 / 编辑） */
  title: ReactNode;
  /** 描述 */
  description: ReactNode;
  /** 保存进行中 */
  saving: boolean;
  /** 空闲态按钮文案（缺省 `admin-pages.save`） */
  saveLabel?: ReactNode;
  /** 进行中按钮文案（缺省 `admin-pages.saving`） */
  busyLabel?: ReactNode;
  /** SheetContent 宽度类名（各模块内容宽度不同） */
  contentClassName: string;
  /** 保存回调 */
  onSave: () => void;
  /** 字段区块 */
  children: ReactNode;
}

/**
 * 内容表单 Sheet 外壳：标题 / 描述 + 字段区块 + 全宽保存按钮。
 *
 * 保存按钮在 `saving` 期间禁用并展示进行中文案。
 *
 * @param props - 组件属性
 * @returns Sheet JSX
 */
export function ContentFormSheet({
  open,
  onOpenChange,
  title,
  description,
  saving,
  saveLabel,
  busyLabel,
  contentClassName,
  onSave,
  children,
}: ContentFormSheetProps): ReactNode {
  const shared = useIntlayer("admin-pages");
  const idleLabel = saveLabel ?? shared["admin-pages.save"] ?? "保存";
  const savingLabel = busyLabel ?? shared["admin-pages.saving"] ?? "保存中...";
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className={contentClassName}>
        <div className="flex min-h-0 flex-1 flex-col">
          <SheetHeader className="shrink-0">
            <SheetTitle>{title}</SheetTitle>
            <SheetDescription>{description}</SheetDescription>
          </SheetHeader>
          {/* 长表单：字段区独立滚动，标题与保存按钮固定可见 */}
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto border-y px-6 py-4">
            {children}
          </div>
          <SheetFooter className="shrink-0">
            <Button className="w-full" onClick={onSave} disabled={saving}>
              {saving ? savingLabel : idleLabel}
            </Button>
          </SheetFooter>
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** 标题字段属性 */
export interface ContentTitleFieldProps {
  /** 输入框 id（同时作为 Label 的 htmlFor，E2E 依赖） */
  id: string;
  /** 字段标签（必填标记由本层拼接） */
  label: ReactNode;
  /** 受控值 */
  value: string;
  /** 值变更回调 */
  onValueChange: (value: string) => void;
}

/**
 * 标题字段（Label + 必填标记 + Input）。
 *
 * @param props - 组件属性
 * @returns 字段 JSX
 */
export function ContentTitleField({
  id,
  label,
  value,
  onValueChange,
}: ContentTitleFieldProps): ReactNode {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label} *</Label>
      <Input id={id} value={value} onChange={(e) => onValueChange(e.target.value)} />
    </div>
  );
}

/** 消费范围字典字段（admin-announcements / admin-banners 同名键） */
export interface ContentScopeLabels {
  formChannels: ReactNode;
  formChannelWeb: ReactNode;
  formChannelApi: ReactNode;
  formRoles: ReactNode;
  formAllRoles: ReactNode;
  formRoleHint: ReactNode;
}

/** 消费范围字段组属性 */
export interface ContentScopeFieldProps {
  /** 消费范围值（渠道 + 可见角色） */
  value: ConsumptionScopeValue;
  /** 值变更回调 */
  onValueChange: (next: ConsumptionScopeValue) => void;
  /** 可消费角色（roles.name） */
  roleOptions: RoleOption[];
  /** 字段文案（页面字典） */
  labels: ContentScopeLabels;
}

/**
 * 消费范围字段组：渠道多选 + 可见角色，复用 §4.1 统一模型的
 * {@link ConsumptionScopeFields}，字典文案兜底收敛在本层。
 *
 * @param props - 组件属性
 * @returns 字段组 JSX
 */
export function ContentScopeField({
  value,
  onValueChange,
  roleOptions,
  labels,
}: ContentScopeFieldProps): ReactNode {
  return (
    <ConsumptionScopeFields
      value={value}
      onChange={onValueChange}
      roleOptions={roleOptions}
      labels={{
        channels: displayText(labels.formChannels ?? "消费渠道"),
        channelWeb: displayText(labels.formChannelWeb ?? "网页端 (web)"),
        channelApi: displayText(labels.formChannelApi ?? "外部 API (api)"),
        roles: displayText(labels.formRoles ?? "可见角色"),
        allRoles: displayText(labels.formAllRoles ?? "全部角色可见"),
        roleHint: displayText(labels.formRoleHint ?? "仅以下角色可见"),
      }}
    />
  );
}

/** 消费窗口字段组属性 */
export interface ContentWindowFieldsProps {
  /** 输入框 id 前缀（`<idPrefix>-starts` / `<idPrefix>-ends`，E2E 依赖） */
  idPrefix: string;
  /** 时间窗（datetime-local 本地值，空串表示不限） */
  value: { startsAt: string; endsAt: string };
  /** 时间窗变更回调 */
  onValueChange: (next: { startsAt: string; endsAt: string }) => void;
  /** 字段与说明文案（页面字典） */
  labels: { start: ReactNode; end: ReactNode; hint: ReactNode };
}

/**
 * 消费窗口字段组：开始 / 结束 datetime-local 输入 + 说明文案。
 *
 * `min` 取当前本地时间（禁选过去）；留空表示不限，到期自动下线。
 *
 * @param props - 组件属性
 * @returns 字段组 JSX
 */
export function ContentWindowFields({
  idPrefix,
  value,
  onValueChange,
  labels,
}: ContentWindowFieldsProps): ReactNode {
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-starts`}>{labels.start}</Label>
          <Input
            id={`${idPrefix}-starts`}
            type="datetime-local"
            min={nowLocalInputValue()}
            value={value.startsAt}
            onChange={(e) => onValueChange({ ...value, startsAt: e.target.value })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-ends`}>{labels.end}</Label>
          <Input
            id={`${idPrefix}-ends`}
            type="datetime-local"
            min={nowLocalInputValue()}
            value={value.endsAt}
            onChange={(e) => onValueChange({ ...value, endsAt: e.target.value })}
          />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{labels.hint}</p>
    </>
  );
}

/** 可见性字段组：消费范围 + 时间窗 + 启停。 */
export interface ContentVisibilityFieldsProps {
  /** 时间窗 id 前缀 */
  idPrefix: string;
  /** 三项可见性值 */
  value: {
    scope: ConsumptionScopeValue;
    startsAt: string;
    endsAt: string;
    isActive: boolean;
  };
  /** 局部变更回调 */
  onValueChange: (patch: {
    scope?: ConsumptionScopeValue;
    startsAt?: string;
    endsAt?: string;
    isActive?: boolean;
  }) => void;
  /** 可消费角色 */
  roleOptions: RoleOption[];
  /** 消费范围文案 */
  scopeLabels: ContentScopeLabels;
  /** 时间窗文案 */
  windowLabels: ContentWindowFieldsProps["labels"];
  /** 启停文案 */
  activeLabel: ReactNode;
}

/**
 * 可见性字段组：消费范围 + 时间窗 + 启停（公告/Banner 共用）。
 *
 * @param props - 组件属性
 * @returns 字段组 JSX
 */
export function ContentVisibilityFields({
  idPrefix,
  value,
  onValueChange,
  roleOptions,
  scopeLabels,
  windowLabels,
  activeLabel,
}: ContentVisibilityFieldsProps): ReactNode {
  return (
    <>
      <ContentScopeField
        value={value.scope}
        onValueChange={(scope) => onValueChange({ scope })}
        roleOptions={roleOptions}
        labels={scopeLabels}
      />
      <ContentWindowFields
        idPrefix={idPrefix}
        value={value}
        onValueChange={(window) => onValueChange(window)}
        labels={windowLabels}
      />
      <ContentActiveField
        label={activeLabel}
        checked={value.isActive}
        onCheckedChange={(isActive) => onValueChange({ isActive })}
      />
    </>
  );
}

/** 启停开关属性 */
export interface ContentActiveFieldProps {
  /** 开关文案 */
  label: ReactNode;
  /** 当前值 */
  checked: boolean;
  /** 值变更回调 */
  onCheckedChange: (checked: boolean) => void;
}

/**
 * 启停开关（Checkbox + 文案）：取消勾选即停用。
 *
 * @param props - 组件属性
 * @returns 开关 JSX
 */
export function ContentActiveField({
  label,
  checked,
  onCheckedChange,
}: ContentActiveFieldProps): ReactNode {
  return (
    <label className="flex items-center gap-2 text-sm">
      <Checkbox checked={checked} onCheckedChange={(next) => onCheckedChange(next === true)} />
      {label}
    </label>
  );
}
