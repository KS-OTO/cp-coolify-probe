"use client";

/**
 * OAuth 提供方 4 步向导表单模型（列表页与向导共享的单一来源）。
 *
 * 职责：表单类型与初值、编辑回填、脏数据判定、分步 zod 校验、提交参数映射。
 * 不含任何 React 渲染，便于纯逻辑单测。
 */
import { z } from "zod";

/** 协议类型（与契约 type enum 一致） */
export type ProviderType = "oidc" | "oauth2";

/** 外部角色来源（与契约 roleClaim enum 一致） */
export type RoleClaim = "roles" | "type" | "none";

/** 向导步数（1 基础 / 2 凭据 / 3 范围与映射 / 4 确认） */
export const WIZARD_STEP_COUNT = 4;

/** 向导步骤 */
export type WizardStep = 1 | 2 | 3 | 4;

/** 提供方列表行（keep-internal DAL DTO 的 UI 视图） */
export interface ProviderItem {
  id: string;
  providerId: string;
  name: string;
  type: string;
  clientId: string;
  clientSecretMasked: string;
  discoveryUrl: string | null;
  authorizationUrl: string | null;
  tokenUrl: string | null;
  userinfoUrl: string | null;
  enabled: boolean;
  sortOrder: number;
  scopes: string[];
  // v2.2
  supportsRoles: boolean;
  roleClaim: RoleClaim;
  defaultLocalRole: string | null;
  uniqueFields: string[];
  duplicatePolicy: string;
  createdAt: string;
}

/** 新建/编辑提供方表单（向导四步共用同一对象，切换步骤不丢值） */
export interface ProviderForm {
  /** 对话框是否打开 */
  open: boolean;
  /** 编辑目标（null = 新建） */
  item: ProviderItem | null;
  providerId: string;
  name: string;
  type: ProviderType;
  clientId: string;
  clientSecret: string;
  discoveryUrl: string;
  authorizationUrl: string;
  tokenUrl: string;
  userinfoUrl: string;
  enabled: boolean;
  sortOrder: string;
  supportsRoles: boolean;
  roleClaim: RoleClaim;
  defaultLocalRole: string;
  uniqueFields: string[];
  scopes: string[];
}

/** 新建默认值（OIDC + 标准 scopes + 默认角色能力开启） */
export const EMPTY_PROVIDER_FORM: ProviderForm = {
  open: false,
  item: null,
  providerId: "",
  name: "",
  type: "oidc",
  clientId: "",
  clientSecret: "",
  discoveryUrl: "",
  authorizationUrl: "",
  tokenUrl: "",
  userinfoUrl: "",
  enabled: true,
  sortOrder: "0",
  supportsRoles: true,
  roleClaim: "roles",
  defaultLocalRole: "normal-user",
  uniqueFields: ["email"],
  scopes: ["openid", "profile", "email"],
};

/** 契约 type → 表单 type（未知值回退 oidc） */
function normalizeType(type: string): ProviderForm["type"] {
  return type === "oauth2" ? "oauth2" : "oidc";
}

/** 唯一字段空数组回退 email（保证编辑态至少一项） */
function normalizeUniqueFields(fields: string[] | null | undefined): string[] {
  return fields?.length ? fields : ["email"];
}

/** 提供方 → 编辑表单初值（clientSecret 留空表示不修改；唯一字段空数组回退 email） */
export function toEditForm(item: ProviderItem): ProviderForm {
  return {
    open: true,
    item,
    providerId: item.providerId,
    name: item.name,
    type: normalizeType(item.type),
    clientId: item.clientId,
    clientSecret: "",
    discoveryUrl: item.discoveryUrl ?? "",
    authorizationUrl: item.authorizationUrl ?? "",
    tokenUrl: item.tokenUrl ?? "",
    userinfoUrl: item.userinfoUrl ?? "",
    enabled: item.enabled,
    sortOrder: String(item.sortOrder ?? 0),
    supportsRoles: item.supportsRoles ?? false,
    roleClaim: item.roleClaim ?? "roles",
    defaultLocalRole: item.defaultLocalRole ?? "normal-user",
    uniqueFields: normalizeUniqueFields(item.uniqueFields),
    scopes: item.scopes ?? [],
  };
}

/** 与基线比较的标量字段（数组字段单独按集合比较） */
const DIRTY_SCALAR_FIELDS = [
  "providerId",
  "name",
  "type",
  "clientId",
  "clientSecret",
  "discoveryUrl",
  "authorizationUrl",
  "tokenUrl",
  "userinfoUrl",
  "enabled",
  "sortOrder",
  "supportsRoles",
  "roleClaim",
  "defaultLocalRole",
] as const satisfies readonly (keyof ProviderForm)[];

/** 字符串集合是否相同（顺序无关） */
function sameStringSet(left: string[], right: string[]): boolean {
  if (left.length !== right.length) return false;
  const rightSet = new Set(right);
  return left.every((value) => rightSet.has(value));
}

/** 表单是否有未保存改动（与打开时的基线比较；用于关闭二次确认） */
export function isFormDirty(form: ProviderForm): boolean {
  const baseline = form.item ? toEditForm(form.item) : EMPTY_PROVIDER_FORM;
  return (
    DIRTY_SCALAR_FIELDS.some((field) => form[field] !== baseline[field]) ||
    !sameStringSet(form.uniqueFields, baseline.uniqueFields) ||
    !sameStringSet(form.scopes, baseline.scopes)
  );
}

export interface WizardStepMessages {
  providerIdRequired: string;
  providerNameRequired: string;
  clientIdRequired: string;
  discoveryUrlRequired: string;
  authorizationUrlRequired: string;
  tokenUrlRequired: string;
  urlSchemeInvalid: string;
  defaultLocalRoleRequired: string;
  uniqueFieldsRequired: string;
}

/** https 端点白名单（空串放行，必填由 superRefine 按协议判定） */
function httpsOrBlank(message: string) {
  return z
    .string()
    .refine((value) => !value.trim() || /^https:\/\//i.test(value.trim()), { message });
}

/** 第 1 步（基础信息 + 端点）schema */
function basicSchema(messages: WizardStepMessages) {
  return z
    .object({
      providerId: z.string().trim().min(1, messages.providerIdRequired),
      name: z.string().trim().min(1, messages.providerNameRequired),
      type: z.enum(["oidc", "oauth2"]),
      discoveryUrl: httpsOrBlank(messages.urlSchemeInvalid),
      authorizationUrl: httpsOrBlank(messages.urlSchemeInvalid),
      tokenUrl: httpsOrBlank(messages.urlSchemeInvalid),
      userinfoUrl: httpsOrBlank(messages.urlSchemeInvalid),
    })
    .superRefine((value, ctx) => {
      if (value.type === "oidc" && !value.discoveryUrl.trim()) {
        ctx.addIssue({
          code: "custom",
          path: ["discoveryUrl"],
          message: messages.discoveryUrlRequired,
        });
      }
      if (value.type === "oauth2" && !value.authorizationUrl.trim()) {
        ctx.addIssue({
          code: "custom",
          path: ["authorizationUrl"],
          message: messages.authorizationUrlRequired,
        });
      }
      if (value.type === "oauth2" && !value.tokenUrl.trim()) {
        ctx.addIssue({ code: "custom", path: ["tokenUrl"], message: messages.tokenUrlRequired });
      }
    });
}

/** 第 2 步（凭据）schema：secret 可空（PKCE / public client），编辑时留空 = 不改 */
function credentialsSchema(messages: WizardStepMessages) {
  return z.object({
    clientId: z.string().trim().min(1, messages.clientIdRequired),
    clientSecret: z.string(),
  });
}

/** 第 3 步（scopes 与角色/唯一字段映射）schema */
function mappingSchema(messages: WizardStepMessages) {
  return z
    .object({
      scopes: z.array(z.string().trim().min(1)),
      supportsRoles: z.boolean(),
      roleClaim: z.enum(["roles", "type", "none"]),
      defaultLocalRole: z.string(),
      uniqueFields: z.array(z.string()).min(1, messages.uniqueFieldsRequired),
    })
    .superRefine((value, ctx) => {
      // 无角色源（关闭角色能力或 roleClaim=none）必须配置默认本地角色
      if ((!value.supportsRoles || value.roleClaim === "none") && !value.defaultLocalRole.trim()) {
        ctx.addIssue({
          code: "custom",
          path: ["defaultLocalRole"],
          message: messages.defaultLocalRoleRequired,
        });
      }
    });
}

/**
 * 校验某一步（zod schema 按步选择；第 4 步只读无校验）。
 *
 * @param step - 目标步骤
 * @param form - 当前表单
 * @param messages - 本地化错误文案
 * @returns 首条错误文案；通过返回 null
 */
export function validateStep(
  step: WizardStep,
  form: ProviderForm,
  messages: WizardStepMessages,
): string | null {
  const schema =
    step === 1
      ? basicSchema(messages)
      : step === 2
        ? credentialsSchema(messages)
        : step === 3
          ? mappingSchema(messages)
          : null;
  if (!schema) return null;
  const parsed = schema.safeParse(form);
  return parsed.success ? null : (parsed.error.issues[0]?.message ?? null);
}

/**
 * 全量校验（提交前兜底）：返回首个失败步骤与文案。
 *
 * @param form - 当前表单
 * @param messages - 本地化错误文案
 * @returns 失败步骤与文案；全部通过返回 null
 */
export function findInvalidStep(
  form: ProviderForm,
  messages: WizardStepMessages,
): { step: WizardStep; message: string } | null {
  for (const step of [1, 2, 3] as const) {
    const message = validateStep(step, form, messages);
    if (message) return { step, message };
  }
  return null;
}

/** sortOrder 输入串 → 非负整数（非法值回退 0） */
function sortOrderValue(raw: string): number {
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** 端点参数（按协议只提交生效字段；编辑时清空 = 删除该端点） */
function endpointValues(form: ProviderForm): Record<string, string> {
  if (form.type === "oauth2") {
    const values: Record<string, string> = {};
    if (form.authorizationUrl.trim()) values.authorizationUrl = form.authorizationUrl.trim();
    if (form.tokenUrl.trim()) values.tokenUrl = form.tokenUrl.trim();
    if (form.userinfoUrl.trim()) values.userinfoUrl = form.userinfoUrl.trim();
    return values;
  }
  const discoveryUrl = form.discoveryUrl.trim();
  return discoveryUrl ? { discoveryUrl } : {};
}

/**
 * 表单 → Server Action 保存参数。
 *
 * clientSecret 仅在填写时提交（留空 = 不修改，密钥不回显）；
 * scopes 显式提交（编辑时可清空）。
 *
 * @param form - 当前表单
 * @returns 保存参数
 */
export function toSaveValues(form: ProviderForm): Record<string, unknown> {
  const scopes: string[] = [];
  for (const scope of form.scopes) {
    const trimmed = scope.trim();
    if (trimmed) scopes.push(trimmed);
  }
  const values: Record<string, unknown> = {
    name: form.name.trim(),
    type: form.type,
    clientId: form.clientId.trim(),
    enabled: form.enabled,
    sortOrder: sortOrderValue(form.sortOrder),
    scopes,
    // v2.2：角色能力声明与唯一字段
    supportsRoles: form.supportsRoles,
    roleClaim: form.roleClaim,
    ...(form.supportsRoles && form.roleClaim !== "none"
      ? {}
      : { defaultLocalRole: form.defaultLocalRole.trim() }),
    uniqueFields: form.uniqueFields,
    duplicatePolicy: "reject",
    ...endpointValues(form),
  };
  if (form.clientSecret.trim()) {
    values.clientSecret = form.clientSecret.trim();
  }
  return values;
}
