"use client";

import { useEffect, useState } from "react";
/**
 * 公告表单 Sheet（新增 / 编辑共用，alert/rich 双形态）。
 *
 * 用户故事：US-06~09（公告管理、双形态编辑、消费范围）。
 *
 * Sheet 外壳、标题字段、消费范围 / 消费窗口 / 启停字段组复用内容公共层
 * `@/components/content/admin-content-atoms`；本文件只保留公告专属差异：
 * 内容形式与变体、正文编辑器与提交校验。
 */

import { useIntlayer } from "next-intlayer";
import { toast } from "sonner";

import {
  adminCreateAnnouncement,
  adminGetAnnouncement,
  adminUpdateAnnouncement,
} from "@/actions/content";
import {
  ContentActiveField,
  ContentFormSheet,
  ContentTitleField,
  ContentVisibilityFields,
  useContentFormSave,
  type RoleOption,
} from "@/components/content/admin-content-atoms";
import { RichTextEditor } from "@/components/content/rich-text-editor";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { asEnum } from "@/db/rows";
import { displayText } from "@/lib/text";

import {
  EMPTY_ANNOUNCEMENT_FORM,
  announcementFormToPayload,
  announcementItemToForm,
  defaultEndsAtValue,
  type AnnouncementForm,
  type AnnouncementItem,
} from "./announcement-form.helpers";

export type { AnnouncementForm, AnnouncementItem } from "./announcement-form.helpers";

/** 表单字段区块共用属性 */
interface AnnouncementFormFields {
  form: AnnouncementForm;
  /** 表单回写（字段变更后整体替换） */
  setForm: (next: AnnouncementForm) => void;
  /** 正文回填加载中（#122：编辑打开时详情异步拉取） */
  contentLoading: boolean;
}

/** 含可消费角色的字段区块属性 */
interface AnnouncementScopeFields extends AnnouncementFormFields {
  /** 可消费角色（系统角色列表——#2/#5 体验审查） */
  roleOptions: RoleOption[];
}

/** 标题 / 内容形式 / 正文区块 */
function AnnouncementFieldsContent({ form, setForm, contentLoading }: AnnouncementFormFields) {
  const content = useIntlayer("admin-announcements");
  return (
    <>
      <ContentTitleField
        id="announcement-title"
        label={content.formTitle}
        value={form.title}
        onValueChange={(title) => setForm({ ...form, title })}
      />
      <div className="grid grid-cols-2 gap-3">
        <AnnouncementFieldsType form={form} setForm={setForm} contentLoading={contentLoading} />
        {form.contentType === "alert" && (
          <AnnouncementFieldsVariant
            form={form}
            setForm={setForm}
            contentLoading={contentLoading}
          />
        )}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="announcement-content">{content.formContent} *</Label>
        {contentLoading ? (
          <p className="text-xs text-muted-foreground">{displayText(content.contentLoading)}</p>
        ) : null}
        {form.contentType === "alert" ? (
          <Textarea
            id="announcement-content"
            value={form.content}
            onChange={(e) => setForm({ ...form, content: e.target.value })}
            rows={3}
            maxLength={500}
            placeholder={displayText(content.formAlertContentHint ?? "简短描述（500 字以内）")}
          />
        ) : (
          <RichTextEditor
            value={form.content}
            onChange={(html) => setForm({ ...form, content: html })}
          />
        )}
      </div>
    </>
  );
}

/** 内容形式区块（切换形式清空正文，避免 alert/rich 内容串味） */
function AnnouncementFieldsType({ form, setForm }: AnnouncementFormFields) {
  const content = useIntlayer("admin-announcements");
  return (
    <div className="space-y-1.5">
      <Label>{content.formContentType}</Label>
      <Select
        value={form.contentType}
        onValueChange={(v) =>
          setForm({
            ...form,
            contentType: asEnum(v, ["alert", "rich"] as const, "alert"),
            content: "",
          })
        }
      >
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="alert">{content.contentTypeAlert}</SelectItem>
          <SelectItem value="rich">{content.contentTypeRich}</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}

/** alert 变体区块 */
function AnnouncementFieldsVariant({ form, setForm }: AnnouncementFormFields) {
  const content = useIntlayer("admin-announcements");
  return (
    <div className="space-y-1.5">
      <Label>{content.formAlertVariant}</Label>
      <Select
        value={form.alertVariant}
        onValueChange={(v) =>
          setForm({
            ...form,
            alertVariant: asEnum(v, ["info", "warning", "error", "success", ""] as const, ""),
          })
        }
      >
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="info">{content.alertVariantInfo}</SelectItem>
          <SelectItem value="warning">{content.alertVariantWarning}</SelectItem>
          <SelectItem value="error">{content.alertVariantError}</SelectItem>
          <SelectItem value="success">{content.alertVariantSuccess}</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}

/** 置顶 / 消费范围 / 时间窗 / 启停区块 */
function AnnouncementFieldsScope({ form, setForm, roleOptions }: AnnouncementScopeFields) {
  const content = useIntlayer("admin-announcements");
  return (
    <>
      <ContentActiveField
        label={content.formIsPinned}
        checked={form.isPinned}
        onCheckedChange={(isPinned) => setForm({ ...form, isPinned })}
      />
      <ContentVisibilityFields
        idPrefix="announcement"
        value={form}
        onValueChange={(patch) => setForm({ ...form, ...patch })}
        roleOptions={roleOptions}
        scopeLabels={content}
        windowLabels={{
          start: content.formStartsAt,
          end: content.formEndsAt,
          hint: content.formWindowHint,
        }}
        activeLabel={content.formIsActive}
      />
    </>
  );
}

/**
 * #122：编辑打开时按 id 拉取含正文详情并回填表单。
 *
 * 列表项不含正文（契约剥离），公开详情端点仅「展示中」可达——由管理端
 * `adminGetAnnouncement` 提供停用/过期公告的回填数据源。拉取期间返回
 * loading，调用方借此禁用保存（正文未回填前不得提交）。
 *
 * 表单状态由本 hook 持有并返回给调用方：effect 只更新 hook 自身状态，
 * 不向父级推送（react-doctor no-pass-live-state-to-parent）。
 *
 * @param open - 抽屉开合
 * @param editing - 编辑目标行（列表形状，无 content）
 * @returns 表单状态、回写函数与正文回填加载状态
 */
function useAnnouncementForm(
  open: boolean,
  editing: AnnouncementItem | null,
): {
  form: AnnouncementForm;
  setForm: React.Dispatch<React.SetStateAction<AnnouncementForm>>;
  contentLoading: boolean;
} {
  // 打开时由父级 key 重建组件（state 初始化器重置——替代 effect 同步 prop，
  // 消除 react-doctor no-adjust-state-on-prop-change）
  const [form, setForm] = useState<AnnouncementForm>(() =>
    editing
      ? announcementItemToForm(editing)
      : // #2 体验审查：新增默认结束时间为未来 14 天 00:00（本地）
        { ...EMPTY_ANNOUNCEMENT_FORM, endsAt: defaultEndsAtValue() },
  );
  const [contentLoading, setContentLoading] = useState(false);

  useEffect(() => {
    if (!open || !editing) return undefined;
    let cancelled = false;
    const load = async () => {
      setContentLoading(true);
      try {
        const res = await adminGetAnnouncement(editing.id);
        if (cancelled) return;
        const detailContent = readDetailContent(res);
        if (detailContent !== null) {
          setForm(announcementItemToForm({ ...editing, content: detailContent }));
          return;
        }
        if (!res.ok) toast.error(res.error?.message ?? "查询失败");
      } finally {
        setContentLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
    // deps 不含 adminPages 类字典（引用每次渲染变化会导致 effect 重入）
  }, [open, editing]);

  return { form, setForm, contentLoading };
}

/**
 * 详情响应 → 正文（#122：类型守卫窄化，不做 inline cast；非对象/无 string 正文 → null）
 *
 * @param res - action 结果
 * @returns 正文文本
 */
function readDetailContent(res: { ok: boolean; data?: unknown }): string | null {
  if (
    !res.ok ||
    typeof res.data !== "object" ||
    res.data === null ||
    !("content" in res.data) ||
    typeof res.data.content !== "string"
  ) {
    return null;
  }
  return res.data.content;
}

/**
 * 公告表单 Sheet（新增/编辑共用，alert/rich 双形态）。
 *
 * 用户故事：US-06~09（公告管理、双形态编辑、消费范围）。
 */
export function AnnouncementFormSheet({
  open,
  onOpenChange,
  editing,
  roleOptions,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: AnnouncementItem | null;
  /** 可消费角色（系统角色列表，父页加载——#2/#5 体验审查） */
  roleOptions: RoleOption[];
  onSaved: () => void;
}) {
  const content = useIntlayer("admin-announcements");
  const adminPages = useIntlayer("admin-pages");
  const { saving, save } = useContentFormSave();
  // #122：编辑模式下正文由详情端点异步回填（列表项不含正文——契约剥离）
  const { form, setForm, contentLoading } = useAnnouncementForm(open, editing);

  return (
    <ContentFormSheet
      open={open}
      onOpenChange={onOpenChange}
      title={editing ? content.edit : content.add}
      description={content.description}
      saving={saving || contentLoading}
      // 空闲/进行中文案由 ContentFormSheet 默认（admin-pages.save / saving）——
      // #124：此前空闲态误传 saving 键导致按钮常显「保存中...」
      // #122：contentLoading 时合并禁用保存（正文未回填前不得提交）
      contentClassName="w-full sm:max-w-2xl"
      onSave={() =>
        void save(() =>
          saveAnnouncementForm({ form, editing, onSaved, onOpenChange, content, adminPages }),
        )
      }
    >
      <AnnouncementFieldsContent form={form} setForm={setForm} contentLoading={contentLoading} />
      <AnnouncementFieldsScope
        form={form}
        setForm={setForm}
        roleOptions={roleOptions}
        contentLoading={contentLoading}
      />
    </ContentFormSheet>
  );
}

/** 公告表单校验 / 保存参数 */
interface AnnouncementSaveOptions {
  /** 当前表单值 */
  form: AnnouncementForm;
  /** 编辑目标（null 表示新增） */
  editing: AnnouncementItem | null;
  /** 保存成功后的刷新回调 */
  onSaved: () => void;
  /** 关闭抽屉 */
  onOpenChange: (open: boolean) => void;
  /** admin-announcements 字典 */
  content: { saved?: unknown; formWindowOrder?: unknown };
  /** admin-pages 字典 */
  adminPages: { "admin-pages.requiredFields"?: unknown; "admin-pages.saving"?: unknown };
}

/** #2 校验：必填 + 时间窗顺序（通过返回 null，否则返回错误提示文案） */
function validateAnnouncementForm({
  form,
  content,
  adminPages,
}: AnnouncementSaveOptions): string | null {
  // content?. ：wire 形状回归防御（#122 实证 undefined 会在此抛 TypeError 静默失败）
  if (!form.title.trim() || !form.content?.trim()) {
    return displayText(adminPages["admin-pages.requiredFields"] ?? "请完整填写必填项");
  }
  if (form.startsAt && form.endsAt && form.endsAt <= form.startsAt) {
    return displayText(content.formWindowOrder ?? "结束时间必须晚于开始时间");
  }
  return null;
}

/** 公告保存（校验 → 创建/更新 → 提示；成功返回 true） */
async function saveAnnouncementForm(options: AnnouncementSaveOptions): Promise<boolean> {
  const { form, editing, onSaved, onOpenChange, content } = options;
  const validationError = validateAnnouncementForm(options);
  if (validationError) {
    toast.error(validationError);
    return false;
  }
  try {
    const result = editing
      ? await adminUpdateAnnouncement(editing.id, announcementFormToPayload(form))
      : await adminCreateAnnouncement(announcementFormToPayload(form));
    if (result.ok) {
      toast.success(displayText(content.saved ?? "保存成功"));
      onOpenChange(false);
      onSaved();
      return true;
    }
    toast.error(result.error?.message ?? "保存失败");
    return false;
  } catch {
    // 网络/鉴权等 action 外部异常：提示并保证状态复位（OCR high）
    toast.error("保存失败，请重试");
    return false;
  }
}
