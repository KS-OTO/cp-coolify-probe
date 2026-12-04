/**
 * 诊断域契约单测（P3-03 / APP API-79）。
 *
 * 锁住路径/方法/状态码与「一个 EC 一个 HTTP 状态」的对外映射：`EC-76` 按目录取 413
 * （APP 册的 409 属 `#64` 待裁），`EC-89` 取 404（通道关闭不是 501）。
 */
import { getOpenAPIMeta } from "@orpc/openapi";

import { describe, expect, it } from "bun:test";

import {
  DIAGNOSTICS_ERROR_CODES,
  DIAGNOSTICS_ERROR_STATUS_MAP,
  bundleOutputSchema,
  diagnosticsContract,
  diagnosticsErrors,
} from "./contracts";

describe("diagnosticsContract", () => {
  it("只暴露一个端点", () => {
    expect(Object.keys(diagnosticsContract)).toEqual(["uploadBundle"]);
  });

  it("路径/方法/成功码/分组固定", () => {
    const meta = getOpenAPIMeta(diagnosticsContract.uploadBundle);
    expect(meta?.method).toBe("POST");
    expect(meta?.path).toBe("/api/v1/diagnostics/bundles");
    expect(meta?.successStatus).toBe(200);
    expect(meta?.tags).toEqual(["diagnostics"]);
  });

  it("安全方案为设备令牌（spec 回调写出）", () => {
    const meta = getOpenAPIMeta(diagnosticsContract.uploadBundle);
    const spec = meta?.spec?.({}) as { security?: Array<Record<string, string[]>> } | undefined;
    expect(spec?.security).toEqual([{ deviceTokenAuth: [] }]);
  });

  it("错误码集合固定", () => {
    expect(Object.keys(diagnosticsErrors).toSorted()).toEqual(Object.values(DIAGNOSTICS_ERROR_CODES).toSorted());
  });

  it("错误码 → HTTP 状态整表固定", () => {
    expect(DIAGNOSTICS_ERROR_STATUS_MAP).toEqual({
      "EC-03": 401,
      "EC-04": 401,
      "EC-89": 404,
      "EC-54": 400,
      "EC-55": 422,
      "EC-76": 413,
      "EC-904": 409,
      "EC-903": 410,
      "EC-69": 426,
      RATE_LIMITED: 429,
      "EC-901": 503,
    });
  });
});

describe("bundleOutputSchema", () => {
  it("通道关闭体（仅两字段）合法", () => {
    expect(bundleOutputSchema.safeParse({ uploadEnabled: false, shareOnly: true }).success).toBe(true);
  });

  it("直传表单必含 method=post_policy", () => {
    const parsed = bundleOutputSchema.safeParse({
      uploadEnabled: true,
      shareOnly: false,
      uploadId: "diag_01",
      status: "awaiting_upload",
      upload: {
        method: "put_object",
        url: "https://storage.test/b",
        fields: {},
        maxBytes: 1024,
        expiresAt: "2026-11-20T10:15:00.000Z",
      },
      storageUrl: null,
      expiresAt: "2026-11-20T10:15:00.000Z",
      replayed: false,
    });
    expect(parsed.success).toBe(false);
  });
});
