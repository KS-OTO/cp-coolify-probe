"use client";

/**
 * 组织新建/编辑对话框（从 `page.tsx` 拆出，控制单文件行数）。
 *
 * 纯受控组件：表单值、保存 busy 与提交回调都由页面持有；本组件只负责
 * 字段渲染与文案，便于页面测试直接断言 `org-name`/`org-parent` 等控件。
 */
import type { ReactNode } from "react";

import { useIntlayer } from "next-intlayer";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

import { ROOT_OPTION_VALUE, type AdminOrgItem } from "./organization-tree";

/** 新建/编辑表单值（与页面状态同构）。 */
export interface OrgFormValues {
  /** 组织名称 */
  name: string;
  /** 描述 */
  description: string;
  /** 父组织 ID（空字符串表示顶层） */
  parentId: string;
  /** 初始管理员邮箱（仅新建生效） */
  initialAdminEmail: string;
}

/** 组织表单对话框属性。 */
export interface OrganizationFormDialogProps {
  /** 是否打开 */
  open: boolean;
  /** 编辑目标（null 表示新建） */
  item: AdminOrgItem | null;
  /** 当前表单值 */
  values: OrgFormValues;
  /** 父级下拉选项（调用方已排除自身子树） */
  parentOptions: { value: string; label: string }[];
  /** 保存中 */
  saving: boolean;
  /** 字段变更（局部 patch） */
  onChange: (patch: Partial<OrgFormValues>) => void;
  /** 打开状态变更（关闭时页面清空表单） */
  onOpenChange: (open: boolean) => void;
  /** 提交保存 */
  onSave: () => void;
}

/**
 * 组织新建/编辑对话框。
 *
 * @param props - 组件属性
 */
export function OrganizationFormDialog({
  open,
  item,
  values,
  parentOptions,
  saving,
  onChange,
  onOpenChange,
  onSave,
}: OrganizationFormDialogProps): ReactNode {
  const content = useIntlayer("admin-organizations");
  const shared = useIntlayer("admin-pages");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{item ? content.drawerEditTitle : content.drawerNewTitle}</DialogTitle>
        </DialogHeader>
        <OrgFormFields
          content={content}
          values={values}
          parentOptions={parentOptions}
          isEdit={item !== null}
          onChange={onChange}
        />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {shared["admin-pages.cancel"]}
          </Button>
          <Button onClick={onSave} disabled={saving}>
            {saving ? shared["admin-pages.saving"] : content.save}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** 表单字段区块属性 */
interface OrgFormFieldsProps {
  content: ReturnType<typeof useIntlayer<"admin-organizations">>;
  values: OrgFormValues;
  parentOptions: { value: string; label: string }[];
  isEdit: boolean;
  onChange: (patch: Partial<OrgFormValues>) => void;
}

/**
 * 组织表单字段区块：名称 / 父级 / 描述，新建时追加初始管理员邮箱。
 *
 * @param props - 字段属性
 * @returns 字段区块 JSX
 */
function OrgFormFields({
  content,
  values,
  parentOptions,
  isEdit,
  onChange,
}: OrgFormFieldsProps): ReactNode {
  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="org-name">{content.formName}</Label>
        <Input
          id="org-name"
          value={values.name}
          onChange={(e) => onChange({ name: e.target.value })}
          placeholder={content.formName}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="org-parent">{content.formParent}</Label>
        <Select
          value={values.parentId === "" ? ROOT_OPTION_VALUE : values.parentId}
          onValueChange={(v) => onChange({ parentId: v === ROOT_OPTION_VALUE ? "" : v })}
        >
          <SelectTrigger id="org-parent" className="w-full">
            <SelectValue placeholder={content.parentPlaceholder} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ROOT_OPTION_VALUE}>{content.parentPlaceholder}</SelectItem>
            {parentOptions.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="org-desc">{content.formDescription}</Label>
        <Textarea
          id="org-desc"
          rows={2}
          value={values.description}
          onChange={(e) => onChange({ description: e.target.value })}
        />
      </div>
      {/* 仅新建可选「指定初始管理员」（裁决 9.1-2；编辑不改成员） */}
      {isEdit ? null : (
        <div className="space-y-1.5">
          <Label htmlFor="org-initial-admin">{content.formInitialAdmin}</Label>
          <Input
            id="org-initial-admin"
            type="email"
            value={values.initialAdminEmail}
            placeholder={content.initialAdminPlaceholder}
            onChange={(e) => onChange({ initialAdminEmail: e.target.value })}
          />
          <p className="text-xs text-muted-foreground">{content.initialAdminHint}</p>
        </div>
      )}
    </div>
  );
}
