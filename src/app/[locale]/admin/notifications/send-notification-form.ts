"use client";

import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
/**
 * 发送通知表单的纯逻辑层：类型、校验、队列文案、角色/用户目录副作用与提交控制器。
 *
 * 与 `send-notification-dialog.tsx` 拆开只为控制单文件行数（≤500），
 * 两者同属发送弹窗，外部只消费 `SendNotificationDialog`。
 */

import { toast } from "sonner";

import {
  adminSendNotification,
  type NotificationAudience,
  type NotificationLevel,
} from "@/actions/notifications";
import { adminListRoleOptions } from "@/actions/roles";
import { adminListUsers } from "@/actions/users";
import { jsonArray, jsonObject } from "@/lib/json";
import { displayText } from "@/lib/text";

/** 标题上限（对齐契约 notifications.adminSend.title 的 maxLength） */
export const TITLE_MAX = 100;
/** 正文上限（对齐契约 notifications.adminSend.content 的 maxLength） */
export const BODY_MAX = 2000;
/** 用户搜索防抖（毫秒） */
const USER_SEARCH_DEBOUNCE_MS = 300;
/** 用户搜索结果条数 */
const USER_SEARCH_PAGE_SIZE = 10;

/** 受众三选一的枚举顺序 */
export const AUDIENCE_KINDS = ["all", "role", "user"] as const;

/** 级别三选一的枚举顺序 */
export const LEVELS: readonly NotificationLevel[] = ["info", "warning", "critical"];

/** 受众类型（三选一） */
export type AudienceKind = NotificationAudience["kind"];

/** admin-notifications 字典字段（显式声明：字典键改名时此处编译期即报错） */
export interface NotifContent {
  /** 入口按钮 / 弹窗标题 */
  sendNotification: ReactNode;
  /** 弹窗说明 */
  sendDescription: ReactNode;
  /** 标题字段标签 */
  sendTitle: ReactNode;
  /** 正文字段标签 */
  sendBody: ReactNode;
  /** 受众分组标签 */
  sendAudience: ReactNode;
  /** 受众：全体用户 */
  audienceAll: ReactNode;
  /** 受众：指定角色 */
  audienceRole: ReactNode;
  /** 受众：指定用户 */
  audienceUser: ReactNode;
  /** 角色下拉标签 */
  sendRole: ReactNode;
  /** 用户搜索标签 */
  sendUser: ReactNode;
  /** 用户搜索占位符 */
  sendUserPlaceholder: ReactNode;
  /** 用户搜索无结果 */
  sendUserEmpty: ReactNode;
  /** 级别分组标签 */
  sendLevel: ReactNode;
  /** 级别：普通 */
  levelInfo: ReactNode;
  /** 级别：提醒 */
  levelWarning: ReactNode;
  /** 级别：重要 */
  levelCritical: ReactNode;
  /** 取消按钮 */
  sendCancel: ReactNode;
  /** 发送按钮 */
  sendSubmit: ReactNode;
  /** 发送中 */
  sendSubmitting: ReactNode;
  /** 成功提示（含 {count}） */
  msgSendSuccess: ReactNode;
  /** 失败提示 */
  msgSendFailed: ReactNode;
}

/** 角色下拉选项 */
export interface RoleOption {
  id: string;
  name: string;
}

/** 用户搜索选项 */
export interface UserOption {
  id: string;
  label: string;
}

/** 发送表单的本地状态 */
export interface SendFormState {
  /** 标题 */
  title: string;
  /** 正文 */
  body: string;
  /** 受众类型 */
  kind: AudienceKind;
  /** 角色名（kind=role 时生效） */
  role: string;
  /** 用户 ID（kind=user 时生效） */
  userId: string;
  /** 用户搜索关键词 */
  keyword: string;
  /** 级别 */
  level: NotificationLevel;
}

/** 发送表单控制器（弹窗内共享的状态与动作） */
export interface SendFormController {
  form: SendFormState;
  busy: boolean;
  roles: RoleOption[];
  userOptions: UserOption[];
  searching: boolean;
  update: (patch: Partial<SendFormState>) => void;
  reset: () => void;
  cancel: () => void;
  selectUser: (user: UserOption) => void;
  submit: () => void;
}

/** 表单初值 */
const INITIAL_FORM: SendFormState = {
  title: "",
  body: "",
  kind: "all",
  role: "",
  userId: "",
  keyword: "",
  level: "info",
};

/** 受众类型守卫（RadioGroup 回传 string） */
export function isAudienceKind(value: string): value is AudienceKind {
  return value === "all" || value === "role" || value === "user";
}

/** 级别类型守卫（RadioGroup 回传 string） */
export function isLevel(value: string): value is NotificationLevel {
  return value === "info" || value === "warning" || value === "critical";
}

/** 从 ActionResult.data 读取实际创建条数（非法形状按 0 处理） */
function readCreated(data: unknown): number {
  if (data && typeof data === "object" && "created" in data && typeof data.created === "number") {
    return data.created;
  }
  return 0;
}

/** 角色列表响应 → 选项（逐项形状校验，丢弃异常行） */
function toRoleOptions(data: unknown): RoleOption[] {
  const rows = jsonArray(data) ?? [];
  return rows.flatMap((row) => {
    const record = jsonObject(row);
    if (!record) return [];
    const id = record.id;
    const name = record.name;
    return typeof id === "string" && typeof name === "string" ? [{ id, name }] : [];
  });
}

/** 用户分页响应 → 选项（名称 + 邮箱，便于区分同名用户） */
function toUserOptions(data: unknown): UserOption[] {
  const rows = jsonArray(jsonObject(data)?.items) ?? [];
  return rows.flatMap((row) => {
    const record = jsonObject(row);
    if (!record) return [];
    const id = record.id;
    const name = record.name;
    if (typeof id !== "string" || typeof name !== "string") return [];
    const email = typeof record.email === "string" ? record.email : null;
    return [{ id, label: email ? `${name}（${email}）` : name }];
  });
}

/** 受众类型文案 */
export function audienceLabel(kind: AudienceKind, content: NotifContent) {
  if (kind === "role") return content.audienceRole;
  if (kind === "user") return content.audienceUser;
  return content.audienceAll;
}

/** 级别文案 */
export function levelLabel(level: NotificationLevel, content: NotifContent) {
  if (level === "warning") return content.levelWarning;
  if (level === "critical") return content.levelCritical;
  return content.levelInfo;
}

/** 表单可否提交（标题/正文非空，且所选受众已填完） */
export function canSubmit(form: SendFormState): boolean {
  if (form.title.trim().length === 0 || form.body.trim().length === 0) return false;
  if (form.kind === "role") return form.role.length > 0;
  if (form.kind === "user") return form.userId.length > 0;
  return true;
}

/** 表单状态 → 发送入参受众 */
function toAudience(form: SendFormState): NotificationAudience {
  if (form.kind === "role") return { kind: "role", role: form.role };
  if (form.kind === "user") return { kind: "user", userId: form.userId };
  return { kind: "all" };
}

/** 触发一次发送（表单值 → 入参），失败由调用方按结果分支提示 */
function postNotification(form: SendFormState) {
  return adminSendNotification({
    title: form.title.trim(),
    body: form.body.trim(),
    audience: toAudience(form),
    level: form.level,
  });
}

/** 角色目录（弹窗打开时按需加载一次） */
function useRoleOptions(open: boolean): RoleOption[] {
  const [roles, setRoles] = useState<RoleOption[]>([]);

  useEffect(() => {
    if (!open || roles.length > 0) return undefined;
    let cancelled = false;
    void (async () => {
      const result = await adminListRoleOptions();
      if (cancelled) return;
      if (result.ok) setRoles(toRoleOptions(result.data));
    })();
    return () => {
      cancelled = true;
    };
  }, [open, roles.length]);

  return roles;
}

/** 用户搜索：enabled 且关键词非空时 300ms 防抖查询 */
function useUserSearch(
  enabled: boolean,
  keyword: string,
): {
  userOptions: UserOption[];
  searching: boolean;
  clearOptions: () => void;
} {
  const [userOptions, setUserOptions] = useState<UserOption[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (!enabled) return undefined;
    const query = keyword.trim();
    if (query.length === 0) return undefined;
    let cancelled = false;
    const timer = setTimeout(() => {
      setSearching(true);
      void (async () => {
        const result = await adminListUsers({
          keyword: query,
          page: 1,
          pageSize: USER_SEARCH_PAGE_SIZE,
        });
        if (cancelled) return;
        setSearching(false);
        if (result.ok) setUserOptions(toUserOptions(result.data));
      })();
    }, USER_SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [enabled, keyword]);

  const clearOptions = useCallback(() => {
    setUserOptions([]);
    setSearching(false);
  }, []);

  return { userOptions, searching, clearOptions };
}

/**
 * 发送表单状态机：角色目录、用户防抖搜索、提交与重置。
 *
 * @param params - 弹窗开关、字典、成功回调与关闭回调
 * @returns 控制器（字段值 + 动作）
 */
export function useSendFormController(params: {
  open: boolean;
  content: NotifContent;
  onSent: () => void;
  onClose: () => void;
}): SendFormController {
  const { open, content, onSent, onClose } = params;
  const [form, setForm] = useState<SendFormState>(INITIAL_FORM);
  const [busy, setBusy] = useState(false);
  const roles = useRoleOptions(open);
  const { userOptions, searching, clearOptions } = useUserSearch(
    open && form.kind === "user",
    form.keyword,
  );

  const update = useCallback((patch: Partial<SendFormState>) => {
    setForm((prev) => ({ ...prev, ...patch }));
  }, []);

  const reset = useCallback(() => {
    setForm(INITIAL_FORM);
    setBusy(false);
    clearOptions();
  }, [clearOptions]);

  const cancel = useCallback(() => {
    reset();
    onClose();
  }, [reset, onClose]);

  const selectUser = (user: UserOption) => {
    clearOptions();
    update({ userId: user.id, keyword: user.label });
  };

  const handleSubmit = async () => {
    if (!canSubmit(form) || busy) return;
    setBusy(true);
    let result: Awaited<ReturnType<typeof adminSendNotification>>;
    try {
      result = await postNotification(form);
    } finally {
      setBusy(false);
    }
    if (!result.ok) {
      toast.error(result.error?.message ?? displayText(content.msgSendFailed));
      return;
    }
    const created = readCreated(result.data);
    toast.success(displayText(content.msgSendSuccess).replace("{count}", displayText(created)));
    onClose();
    reset();
    onSent();
  };

  return {
    form,
    busy,
    roles,
    userOptions,
    searching,
    update,
    reset,
    cancel,
    selectUser,
    submit: () => void handleSubmit(),
  };
}
