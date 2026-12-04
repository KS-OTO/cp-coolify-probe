"use client";

/**
 * 邮件管理页操作层：表单校验、弹窗开关与写操作执行器。
 *
 * 从 `page.tsx` 拆出以控制单文件体积；页面只保留取数、状态与渲染。
 */
import type { Dispatch, SetStateAction } from "react";

import { useIntlayer } from "next-intlayer";
import { toast } from "sonner";

import {
  adminSendTestEmail,
  adminUpdateEmailDefaultLocale,
  adminUpdateEmailScenario,
} from "@/actions/email";
import {
  adminCreateEmailProvider,
  adminDeleteEmailProvider,
  adminUpdateEmailProvider,
  adminVerifyEmailProvider,
  adminVerifySavedEmailProvider,
} from "@/actions/email-provider-actions";
import { toastError } from "@/lib/ui/toast-error";

import type { ScenarioRow } from "./catalog-tabs";
import type { ProviderRow, SmtpForm } from "./email-management-view";
import type { SetSmtpForm, SmtpFormErrors } from "./smtp-fields";

/** admin-email 字典类型 */
export type EmailContent = ReturnType<typeof useIntlayer<"admin-email">>;

/** 新建 Provider 的空表单 */
export const EMPTY_SMTP: SmtpForm = {
  name: "",
  host: "",
  port: 465,
  secure: true,
  username: "",
  password: "",
  fromAddress: "",
  fromName: "",
  replyTo: "",
};

/** 异步状态（loading/busy/error/forbidden 同生命周期，合并防遗漏） */
export interface EmailPageStatus {
  loading: boolean;
  busy: string | null;
  error: string | null;
  /** 权限不足（渲染禁止访问空态，不提供重试） */
  forbidden: boolean;
}

/** 初始异步状态 */
export const INITIAL_STATUS: EmailPageStatus = {
  loading: true,
  busy: null,
  error: null,
  forbidden: false,
};

/** 弹窗目标（编辑/新建/激活/删除共用；同一时刻至多一个非空） */
export interface EmailDialogTarget {
  edit: ProviderRow | null;
  create: boolean;
  delete: ProviderRow | null;
}

/** 无弹窗目标 */
export const NO_DIALOG_TARGET: EmailDialogTarget = {
  edit: null,
  create: false,
  delete: null,
};

/** 页面操作共享上下文（setter + 依赖注入） */
export interface EmailOpContext {
  content: EmailContent;
  load: (showLoading?: boolean) => Promise<boolean>;
  updateStatus: (patch: Partial<EmailPageStatus>) => void;
  updateDialog: (patch: Partial<EmailDialogTarget>) => void;
  setCreateForm: SetSmtpForm;
  setEditForm: SetSmtpForm;
  setFormErrors: Dispatch<SetStateAction<SmtpFormErrors>>;
}

/** 必填字段客户端校验（先于请求给出即时反馈，与服务端 schema 互补） */
export function validateSmtpForm(form: SmtpForm, content: EmailContent): SmtpFormErrors {
  const errors: SmtpFormErrors = {};
  if (!form.name.trim()) errors.name = content.fieldRequired.value;
  if (!form.host.trim()) errors.host = content.fieldRequired.value;
  if (!form.username.trim()) errors.username = content.fieldRequired.value;
  if (!form.fromAddress.trim()) errors.fromAddress = content.fieldRequired.value;
  if (!form.fromName.trim()) errors.fromName = content.fieldRequired.value;
  return errors;
}

/** 打开编辑弹窗（回填表单） */
export function openEditDialog(provider: ProviderRow, ctx: EmailOpContext): void {
  ctx.updateDialog({ edit: provider });
  ctx.setEditForm({
    name: provider.name,
    host: provider.host,
    port: provider.port,
    secure: provider.secure,
    username: provider.username,
    password: "",
    fromAddress: provider.fromAddress,
    fromName: provider.fromName,
    replyTo: provider.replyTo ?? "",
  });
}

/** 打开新建弹窗（清空草稿与校验错误） */
export function openCreateDialog(ctx: EmailOpContext): void {
  ctx.setCreateForm({ ...EMPTY_SMTP });
  ctx.setFormErrors({});
  ctx.updateDialog({ create: true });
}

/** 关闭新建弹窗（重置表单与校验错误） */
export function closeCreateDialog(ctx: EmailOpContext): void {
  ctx.updateDialog({ create: false });
  ctx.setCreateForm({ ...EMPTY_SMTP });
  ctx.setFormErrors({});
}

/** 关闭编辑弹窗（重置表单） */
export function closeEditDialog(ctx: EmailOpContext): void {
  ctx.updateDialog({ edit: null });
  ctx.setEditForm({ ...EMPTY_SMTP });
}

/** 通用操作执行器：busy 态 → 执行 → 刷新列表 → 错误 toast（busy 收敛在 finally） */
async function runEmailOperation(
  key: string,
  operation: () => Promise<{ ok: boolean; error?: { message: string } }>,
  ctx: EmailOpContext,
): Promise<boolean> {
  ctx.updateStatus({ busy: key });
  try {
    const result = await operation();
    if (!result.ok) throw new Error(result.error?.message);
    if (!(await ctx.load(false))) throw new Error(ctx.content.loadingFailed.value);
    return true;
  } catch (operationError) {
    toastError(operationError, ctx.content.operationFailed.value);
    return false;
  } finally {
    ctx.updateStatus({ busy: null });
  }
}

/** 操作执行器 + 成功 toast（可选 onOk 回调） */
async function runWithSuccess(
  key: string,
  operation: () => Promise<{ ok: boolean; error?: { message: string } }>,
  successMessage: string,
  ctx: EmailOpContext,
  onOk?: () => void,
): Promise<boolean> {
  const ok = await runEmailOperation(key, operation, ctx);
  if (ok) {
    toast.success(successMessage);
    onOk?.();
  }
  return ok;
}

/** 草稿（未保存）配置连通性验证 */
export function verifyDraftOperation(createForm: SmtpForm, ctx: EmailOpContext): Promise<boolean> {
  return runWithSuccess(
    "verify-draft",
    () =>
      adminVerifyEmailProvider({
        host: createForm.host,
        port: createForm.port,
        secure: createForm.secure,
        username: createForm.username,
        password: createForm.password,
      }),
    ctx.content.verifySucceeded.value,
    ctx,
  );
}

/** 保存（编辑更新 / 新增创建，成功后重置表单） */
export function saveEmailProvider(
  dialog: EmailDialogTarget,
  createForm: SmtpForm,
  editForm: SmtpForm,
  ctx: EmailOpContext,
): Promise<boolean> {
  const input = dialog.edit ? editForm : createForm;
  const errors = validateSmtpForm(input, ctx.content);
  if (Object.keys(errors).length > 0) {
    ctx.setFormErrors(errors);
    toastError(undefined, ctx.content.validationFailed.value);
    return Promise.resolve(false);
  }
  const payload = { ...input, sourceId: "better_auth" as const, replyTo: input.replyTo || null };
  return runWithSuccess(
    "save",
    () =>
      dialog.edit
        ? adminUpdateEmailProvider(dialog.edit.id, payload)
        : adminCreateEmailProvider(payload),
    ctx.content.saved.value,
    ctx,
    () => {
      if (dialog.edit) {
        closeEditDialog(ctx);
      } else {
        closeCreateDialog(ctx);
      }
    },
  );
}

/** 删除 Provider（无成功 toast，成功后关闭删除弹窗） */
export function deleteProviderOperation(providerId: string, ctx: EmailOpContext): Promise<boolean> {
  return runEmailOperation(
    `delete-${providerId}`,
    () => adminDeleteEmailProvider(providerId),
    ctx,
  ).then((ok) => {
    if (ok) ctx.updateDialog({ delete: null });
    return ok;
  });
}

/** 发送测试邮件 */
export function sendTestEmailOperation(providerId: string, ctx: EmailOpContext): Promise<boolean> {
  return runWithSuccess(
    `test-${providerId}`,
    () => adminSendTestEmail(providerId),
    ctx.content.testSucceeded.value,
    ctx,
  );
}

/** 验证已保存 Provider 连通性 */
export function verifySavedProviderOperation(
  providerId: string,
  ctx: EmailOpContext,
): Promise<boolean> {
  return runWithSuccess(
    `verify-${providerId}`,
    () => adminVerifySavedEmailProvider(providerId),
    ctx.content.verifySucceeded.value,
    ctx,
  );
}

/** 更新场景（启用开关 / 默认模板切换） */
export function updateScenarioOperation(
  row: ScenarioRow,
  update: { enabled?: boolean; activeTemplateId?: string },
  ctx: EmailOpContext,
): Promise<boolean> {
  return runWithSuccess(
    `scenario-${row.scenario.scenarioKey}`,
    () =>
      adminUpdateEmailScenario({
        scenarioKey: row.scenario.scenarioKey,
        enabled: update.enabled ?? row.scenario.enabled,
        activeTemplateId: update.activeTemplateId ?? row.scenario.activeTemplateId,
      }),
    ctx.content.saved.value,
    ctx,
  );
}

/** 保存默认邮件语言（收件人偏好缺失时的模板语言）。 */
export function updateDefaultLocaleOperation(
  locale: string,
  ctx: EmailOpContext,
): Promise<boolean> {
  return runWithSuccess(
    "default-locale",
    () => adminUpdateEmailDefaultLocale(locale),
    ctx.content.saved.value,
    ctx,
  );
}
