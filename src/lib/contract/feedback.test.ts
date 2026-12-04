/**
 * 反馈校验器单测（P3-04 / APP API-48）。
 *
 * 只锁校验层语义：缺失 400 `EC-54`、值非法 422 `EC-55`、归一化结果、
 * 诊断通道门禁与可选字段的空值策略。
 */
import { describe, expect, it } from "bun:test";

import { isUuidV7 } from "@/lib/contract/idempotency";

import {
  FEEDBACK_CONTENT_MAX,
  FEEDBACK_TRACE_MAX,
  isSafeRelativeRoute,
  isSemverWithBuild,
  isLocaleTag,
  validateFeedbackRequest,
} from "./feedback";

/** 幂等键（UUIDv7） */
const CLIENT_ID = "018f8b7c-1a2b-7c3d-8e4f-0123456789ab";

/** 合法请求体 */
function body(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    clientFeedbackId: CLIENT_ID,
    category: "suggestion",
    content: "  希望支持导出  ",
    appVersion: "2.0.0+20100",
    os: "iOS 18.1",
    locale: "zh-Hant",
    includeDiagnostics: false,
    ...overrides,
  };
}

/** 合法选项 */
const disabled = { diagnosticsEnabled: false } as const;

describe("validateFeedbackRequest", () => {
  it("合法请求：正文去空白、幂等键小写、可选字段回 null", () => {
    const result = validateFeedbackRequest(body({ clientFeedbackId: CLIENT_ID.toUpperCase() }), disabled);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toMatchObject({
      clientFeedbackId: CLIENT_ID,
      category: "suggestion",
      content: "希望支持导出",
      contactEmail: null,
      page: null,
      traceId: null,
      includeDiagnostics: false,
      diagnosticBundleId: null,
      appVersion: "2.0.0+20100",
      os: "iOS 18.1",
      locale: "zh-Hant",
    });
  });

  it("缺 clientFeedbackId → EC-54（不是 EC-55）", () => {
    const result = validateFeedbackRequest(body({ clientFeedbackId: undefined }), disabled);
    expect(result).toEqual({ ok: false, violation: { code: "EC-54", field: "clientFeedbackId" } });
  });

  it("旧版 UUIDv4 幂等键 → EC-55 not_uuidv7", () => {
    const v4 = "9f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f";
    const result = validateFeedbackRequest(body({ clientFeedbackId: v4 }), disabled);
    expect(result).toMatchObject({ ok: false, violation: { code: "EC-55", field: "clientFeedbackId" } });
  });

  it("未知分类 → EC-55 unknown", () => {
    const result = validateFeedbackRequest(body({ category: "praise" }), disabled);
    expect(result).toMatchObject({ ok: false, violation: { code: "EC-55", field: "category", reason: "unknown" } });
  });

  it("正文仅空白 → EC-54（视为缺失）", () => {
    const result = validateFeedbackRequest(body({ content: "    " }), disabled);
    expect(result).toEqual({ ok: false, violation: { code: "EC-54", field: "content" } });
  });

  it("正文超上限 → EC-55 length", () => {
    const result = validateFeedbackRequest(body({ content: "x".repeat(FEEDBACK_CONTENT_MAX + 1) }), disabled);
    expect(result).toMatchObject({ ok: false, violation: { code: "EC-55", field: "content", reason: "length" } });
  });

  it("联系方式非法 → EC-55", () => {
    const result = validateFeedbackRequest(body({ contactEmail: "not-an-email" }), disabled);
    expect(result).toMatchObject({ ok: false, violation: { code: "EC-55", field: "contactEmail" } });
  });

  it("page 带协议 → EC-55 not_relative_route", () => {
    const result = validateFeedbackRequest(body({ page: "https://example.com/x" }), disabled);
    expect(result).toMatchObject({
      ok: false,
      violation: { code: "EC-55", field: "page", reason: "not_relative_route" },
    });
  });

  it("traceId 超长 → EC-55 too_long", () => {
    const result = validateFeedbackRequest(body({ traceId: "t".repeat(FEEDBACK_TRACE_MAX + 1) }), disabled);
    expect(result).toMatchObject({ ok: false, violation: { code: "EC-55", field: "traceId" } });
  });

  it("appVersion 非 semver → EC-55 not_semver", () => {
    const result = validateFeedbackRequest(body({ appVersion: "2.0" }), disabled);
    expect(result).toMatchObject({ ok: false, violation: { code: "EC-55", field: "appVersion" } });
  });

  it("locale 用下划线 → EC-55 invalid", () => {
    const result = validateFeedbackRequest(body({ locale: "zh_CN" }), disabled);
    expect(result).toMatchObject({ ok: false, violation: { code: "EC-55", field: "locale" } });
  });

  it("includeDiagnostics 非布尔 → EC-54", () => {
    const result = validateFeedbackRequest(body({ includeDiagnostics: "false" }), disabled);
    expect(result).toEqual({ ok: false, violation: { code: "EC-54", field: "includeDiagnostics" } });
  });

  it("通道开启且带 bundleId → 保留诊断引用", () => {
    const result = validateFeedbackRequest(body({ includeDiagnostics: true, diagnosticBundleId: "diag_01" }), {
      diagnosticsEnabled: true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.includeDiagnostics).toBe(true);
    expect(result.value.diagnosticBundleId).toBe("diag_01");
  });

  it("通道开启但 includeDiagnostics=false → 丢弃本地引用", () => {
    const result = validateFeedbackRequest(body({ includeDiagnostics: false, diagnosticBundleId: "diag_01" }), {
      diagnosticsEnabled: true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.diagnosticBundleId).toBeNull();
  });
});

describe("判定工具", () => {
  it("UUIDv7 只认版本位为 7", () => {
    expect(isUuidV7(CLIENT_ID)).toBe(true);
    expect(isUuidV7(CLIENT_ID.replace("7c3d", "4c3d"))).toBe(false);
    expect(isUuidV7("not-a-uuid")).toBe(false);
  });

  it("semver 允许可选构建号与预发布后缀", () => {
    expect(isSemverWithBuild("2.0.0")).toBe(true);
    expect(isSemverWithBuild("2.0.0+20100")).toBe(true);
    expect(isSemverWithBuild("2.0.0-beta.1")).toBe(true);
    expect(isSemverWithBuild("2.0.0+")).toBe(false);
    expect(isSemverWithBuild("v2.0.0")).toBe(false);
  });

  it("locale 接受 BCP-47 变体", () => {
    expect(isLocaleTag("zh-CN")).toBe(true);
    expect(isLocaleTag("zh-Hant-TW")).toBe(true);
    expect(isLocaleTag("en")).toBe(true);
    expect(isLocaleTag("zh-Hans-CN-x-private")).toBe(false);
  });

  it("站内跳转拒绝协议相对、反斜杠与协议头", () => {
    expect(isSafeRelativeRoute("/settings/privacy")).toBe(true);
    expect(isSafeRelativeRoute("//evil.example")).toBe(false);
    expect(isSafeRelativeRoute("/a\\b")).toBe(false);
    expect(isSafeRelativeRoute("app://x")).toBe(false);
  });
});
