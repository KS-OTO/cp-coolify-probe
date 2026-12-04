import type {
  ChannelValue,
  ConsumptionScopeValue,
} from "@/components/content/consumption-scope-fields";

/** 公告列表行（与服务端 DTO 对齐） */
export interface AnnouncementItem {
  id: string;
  title: string;
  contentType: "alert" | "rich";
  content: string;
  alertVariant: "info" | "warning" | "error" | "success" | null;
  isPinned: boolean;
  channels: string[];
  visibleToRoles: string[] | null;
  isActive: boolean;
  startsAt: string | null;
  endsAt: string | null;
  status: "inactive" | "upcoming" | "active" | "expired";
  createdAt: string;
}

/** 公告表单状态 */
export interface AnnouncementForm {
  title: string;
  contentType: "alert" | "rich";
  content: string;
  alertVariant: "info" | "warning" | "error" | "success" | "";
  isPinned: boolean;
  isActive: boolean;
  startsAt: string;
  endsAt: string;
  scope: ConsumptionScopeValue;
}

export const EMPTY_ANNOUNCEMENT_FORM: AnnouncementForm = {
  title: "",
  contentType: "alert",
  content: "",
  alertVariant: "info",
  isPinned: false,
  isActive: true,
  startsAt: "",
  endsAt: "",
  scope: { channels: ["web", "api"], visibleToRoles: null },
};

/** 日期转 ISO（非法/不完整输入返回 null，防 RangeError 崩溃——OCR medium） */
function toIsoOrNull(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

// #2 体验审查：时间预设/禁选过去/编辑回填复用公共工具（announcement/banner 同源）
import { isoToLocalInputValue } from "@/lib/content/date-input";

export { defaultEndsAtValue } from "@/lib/content/date-input";

/** 表单 → 提交 payload */
export function announcementFormToPayload(form: AnnouncementForm) {
  return {
    title: form.title.trim(),
    contentType: form.contentType,
    content: form.content,
    alertVariant: form.contentType === "alert" ? form.alertVariant || "info" : null,
    isPinned: form.isPinned,
    channels: form.scope.channels,
    visibleToRoles: form.scope.visibleToRoles,
    isActive: form.isActive,
    startsAt: toIsoOrNull(form.startsAt),
    endsAt: toIsoOrNull(form.endsAt),
  };
}

/** 列表行 → 表单（编辑回填；#122：列表项无 content 键，正文由详情拉取后补入） */
export function announcementItemToForm(item: AnnouncementItem): AnnouncementForm {
  return {
    title: item.title,
    contentType: item.contentType,
    content: item.content ?? "",
    alertVariant: item.alertVariant ?? "info",
    isPinned: item.isPinned,
    isActive: item.isActive,
    startsAt: item.startsAt ? isoToLocalInputValue(item.startsAt) : "",
    endsAt: item.endsAt ? isoToLocalInputValue(item.endsAt) : "",
    scope: {
      channels: item.channels.filter(
        (channel): channel is ChannelValue => channel === "web" || channel === "api",
      ),
      visibleToRoles: item.visibleToRoles,
    },
  };
}
