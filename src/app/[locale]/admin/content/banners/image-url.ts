/**
 * Banner 静态图地址校验（P2-14）。
 *
 * 审计结论：Banner 表单只接受 URL 文本，用户填错地址时既无提示也无预览兜底。
 * 本期不启用对象存储上传（`src/lib/storage/types.ts` 的 `ENABLED_SCOPES` 仅开放
 * avatar，Banner 上传需同时改 storage scope、上传 Action 与权限，超出本页范围），
 * 因此按审计建议的最低要求落地：地址格式校验 + 可达性预览 + 失败提示。
 *
 * 约定（与字典文案「静态图地址（https）」一致）：
 * - 站内相对路径：以单个 `/` 开头（`//host` 视为协议相对外链，不接受）；
 * - 外链：必须是可解析的 https URL；
 * - 其余一律判为非法。
 */

/** 图片地址校验结果 */
export type BannerImageUrlState = "empty" | "ok" | "invalid";

/**
 * 校验 Banner 图片地址。
 *
 * @param raw 用户输入的原始地址
 * @returns `empty`（未填写）/ `ok`（可尝试加载）/ `invalid`（格式不允许）
 */
export function checkBannerImageUrl(raw: string): BannerImageUrlState {
  const value = raw.trim();
  if (value.length === 0) return "empty";
  if (value.startsWith("/")) {
    return value.startsWith("//") || value.length < 2 ? "invalid" : "ok";
  }
  if (!value.startsWith("https://")) return "invalid";
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" && parsed.hostname.length > 0 ? "ok" : "invalid";
  } catch {
    return "invalid";
  }
}
