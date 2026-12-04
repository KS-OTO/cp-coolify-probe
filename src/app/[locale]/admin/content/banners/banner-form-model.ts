/**
 * Banner 表单模型（类型 / 初始值 / 转换，供表单与列表页共享）。
 */
import type {
  ChannelValue,
  ConsumptionScopeValue,
} from "@/components/content/consumption-scope-fields";

export interface BannerForm {
  title: string;
  placementId: string;
  imageUrl: string;
  mediaUrl: string;
  mediaType: "image" | "video" | "";
  linkType: "none" | "url" | "internal" | "announcement";
  linkValue: string;
  linkTarget: "_self" | "_blank";
  sortOrder: number;
  isActive: boolean;
  startsAt: string;
  endsAt: string;
  scope: ConsumptionScopeValue;
}

export const EMPTY_BANNER_FORM: BannerForm = {
  title: "",
  placementId: "",
  imageUrl: "",
  mediaUrl: "",
  mediaType: "",
  linkType: "none",
  linkValue: "",
  linkTarget: "_self",
  sortOrder: 0,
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

export function bannerFormToPayload(form: BannerForm) {
  return {
    title: form.title.trim(),
    placementId: form.placementId,
    imageUrl: form.imageUrl.trim(),
    mediaUrl: form.mediaUrl.trim() || null,
    mediaType: form.mediaType || null,
    linkType: form.linkType,
    linkValue: form.linkValue.trim() || undefined,
    linkTarget: form.linkTarget,
    channels: form.scope.channels,
    visibleToRoles: form.scope.visibleToRoles,
    sortOrder: form.sortOrder,
    isActive: form.isActive,
    startsAt: toIsoOrNull(form.startsAt),
    endsAt: toIsoOrNull(form.endsAt),
  };
}

// #2 体验审查：时间预设/禁选过去/编辑回填复用公共工具（announcement/banner 同源）
import { isoToLocalInputValue } from "@/lib/content/date-input";
export {
  defaultEndsAtValue,
  isoToLocalInputValue,
  nowLocalInputValue,
} from "@/lib/content/date-input";

export function bannerItemToForm(item: {
  mediaUrl: string | null;
  mediaType: "image" | "video" | null;
  linkType: BannerForm["linkType"];
  linkValue: string | null;
  linkTarget: "_self" | "_blank";
  startsAt: string | null;
  endsAt: string | null;
  channels: string[];
  visibleToRoles: string[] | null;
  title: string;
  placementId: string;
  imageUrl: string;
  sortOrder: number;
  isActive: boolean;
}): BannerForm {
  return {
    title: item.title,
    placementId: item.placementId,
    imageUrl: item.imageUrl,
    mediaUrl: item.mediaUrl ?? "",
    mediaType: item.mediaType ?? "",
    linkType: item.linkType,
    linkValue: item.linkValue ?? "",
    linkTarget: item.linkTarget,
    sortOrder: item.sortOrder,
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
