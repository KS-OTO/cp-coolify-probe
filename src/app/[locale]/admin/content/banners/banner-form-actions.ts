/**
 * Banner 表单保存动作（#2 体验审查拆分——banner-form-sheet 超行数门禁）。
 *
 * - `validateBannerInput`：必填 + 时间窗顺序校验（纯函数，可单测）
 * - `saveBannerForm`：校验 → 创建/更新 → 提示（sonner toast）
 */
import { toast } from "sonner";

import { adminCreateBanner, adminUpdateBanner } from "@/actions/content";
import { displayText } from "@/lib/text";

import type { BannerForm } from "./banner-form-model";
import { bannerFormToPayload } from "./banner-form-model";

/** Banner 输入校验（必填 + 时间窗顺序；通过返回 null，否则返回错误提示文案） */
export function validateBannerInput(
  form: BannerForm,
  content: { formWindowOrder?: unknown },
): string | null {
  if (!form.title.trim() || !form.placementId || !form.imageUrl.trim()) {
    return "请完整填写必填项";
  }
  // #2 体验审查：时间窗顺序校验（两者都填时结束必须晚于开始）
  if (form.startsAt && form.endsAt && form.endsAt <= form.startsAt) {
    return displayText(content.formWindowOrder ?? "结束时间必须晚于开始时间");
  }
  return null;
}

/** Banner 保存（校验 → 创建/更新 → 提示；成功返回 true） */
export async function saveBannerForm(
  form: BannerForm,
  editing: { id: string } | null,
  onSaved: () => void,
  onOpenChange: (open: boolean) => void,
  content: { formWindowOrder?: unknown },
): Promise<boolean> {
  const validationError = validateBannerInput(form, content);
  if (validationError) {
    toast.error(validationError);
    return false;
  }
  try {
    const result = editing
      ? await adminUpdateBanner(editing.id, bannerFormToPayload(form))
      : await adminCreateBanner(bannerFormToPayload(form));
    if (result.ok) {
      toast.success("保存成功");
      onOpenChange(false);
      onSaved();
      return true;
    }
    toast.error(result.error?.message ?? "保存失败");
    return false;
  } catch {
    // 网络/鉴权等 action 外部异常（OCR medium）
    toast.error("保存失败，请重试");
    return false;
  }
}
