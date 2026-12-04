/**
 * 诊断包请求校验单测（P3-03 / APP API-79）。
 *
 * 校验顺序是契约的一部分（首错即返回、字段顺序固定），所以逐条断言 `code/field/reason`
 * 而不只看 `ok`。
 */
import { describe, expect, it } from "bun:test";

import {
  DIAGNOSTICS_MAX_BYTES_CEILING,
  DIAGNOSTICS_MAX_BYTES_DEFAULT,
  DIAGNOSTICS_MAX_BYTES_ENV,
  resolveDiagnosticsMaxBytes,
  validateDiagnosticsRequest,
} from "./diagnostics";

/** 合法请求体 */
function body(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    bundleSha256: "a".repeat(64),
    sizeBytes: 512,
    includesLogs: true,
    bundleVersion: "1",
    sensitiveScan: { state: "passed", scannerVersion: "scan-1", findingCount: 0 },
    ...overrides,
  };
}

describe("resolveDiagnosticsMaxBytes", () => {
  it("缺省 20 MiB", () => {
    expect(resolveDiagnosticsMaxBytes({})).toBe(DIAGNOSTICS_MAX_BYTES_DEFAULT);
  });

  it("环境变量覆盖", () => {
    expect(resolveDiagnosticsMaxBytes({ [DIAGNOSTICS_MAX_BYTES_ENV]: "1048576" })).toBe(1048576);
  });

  it("超过硬顶夹到 64 MiB", () => {
    expect(resolveDiagnosticsMaxBytes({ [DIAGNOSTICS_MAX_BYTES_ENV]: "999999999" })).toBe(
      DIAGNOSTICS_MAX_BYTES_CEILING,
    );
  });

  it("非数字或非正数回落缺省", () => {
    expect(resolveDiagnosticsMaxBytes({ [DIAGNOSTICS_MAX_BYTES_ENV]: "abc" })).toBe(DIAGNOSTICS_MAX_BYTES_DEFAULT);
    expect(resolveDiagnosticsMaxBytes({ [DIAGNOSTICS_MAX_BYTES_ENV]: "0" })).toBe(DIAGNOSTICS_MAX_BYTES_DEFAULT);
  });
});

describe("validateDiagnosticsRequest", () => {
  it("合法请求归一化（缺省 bundleVersion → null）", () => {
    const checked = validateDiagnosticsRequest(body({ bundleVersion: undefined }), 1_048_576);
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    expect(checked.value).toEqual({
      bundleSha256: "a".repeat(64),
      sizeBytes: 512,
      includesLogs: true,
      bundleVersion: null,
      sensitiveScan: { state: "passed", scannerVersion: "scan-1", findingCount: 0 },
    });
  });

  it("非对象 → EC-55 body/not_object", () => {
    const checked = validateDiagnosticsRequest("nope", 1024);
    expect(checked.ok).toBe(false);
    if (checked.ok) return;
    expect(checked.violation).toMatchObject({ code: "EC-55", field: "body", reason: "not_object" });
  });

  it("缺摘要 → EC-54", () => {
    const checked = validateDiagnosticsRequest(body({ bundleSha256: undefined }), 1024);
    expect(checked.ok).toBe(false);
    if (checked.ok) return;
    expect(checked.violation).toMatchObject({
      code: "EC-54",
      field: "bundleSha256",
      reason: "required",
    });
  });

  it("摘要大写/长度不符 → EC-55 format", () => {
    for (const bad of ["A".repeat(64), "a".repeat(63), "z".repeat(64)]) {
      const checked = validateDiagnosticsRequest(body({ bundleSha256: bad }), 1024);
      expect(checked.ok).toBe(false);
      if (checked.ok) return;
      expect(checked.violation).toMatchObject({ code: "EC-55", field: "bundleSha256" });
    }
  });

  it("sizeBytes 非正整数 → EC-55", () => {
    for (const bad of [0, -1, 1.5, "1"]) {
      const checked = validateDiagnosticsRequest(body({ sizeBytes: bad }), 1024);
      expect(checked.ok).toBe(false);
      if (checked.ok) return;
      expect(checked.violation).toMatchObject({
        code: "EC-55",
        field: "sizeBytes",
        reason: "not_positive_integer",
      });
    }
  });

  it("sizeBytes 超上界 → EC-76 且带回 maxBytes", () => {
    const checked = validateDiagnosticsRequest(body({ sizeBytes: 2048 }), 1024);
    expect(checked.ok).toBe(false);
    if (checked.ok) return;
    expect(checked.violation).toEqual({
      code: "EC-76",
      field: "sizeBytes",
      reason: "bundle_too_large",
      data: { maxBytes: 1024 },
    });
  });

  it("includesLogs 缺省或非布尔 → EC-54 / EC-55", () => {
    const missing = validateDiagnosticsRequest(body({ includesLogs: undefined }), 1024);
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.violation.code).toBe("EC-54");

    const wrong = validateDiagnosticsRequest(body({ includesLogs: "yes" }), 1024);
    expect(wrong.ok).toBe(false);
    if (!wrong.ok) expect(wrong.violation).toMatchObject({ code: "EC-55", reason: "not_boolean" });
  });

  it("sensitiveScan 缺失 → EC-54，state 未知 → EC-55", () => {
    const missing = validateDiagnosticsRequest(body({ sensitiveScan: undefined }), 1024);
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.violation).toMatchObject({ field: "sensitiveScan" });

    const unknownState = validateDiagnosticsRequest(
      body({ sensitiveScan: { state: "maybe", scannerVersion: "s", findingCount: 0 } }),
      1024,
    );
    expect(unknownState.ok).toBe(false);
    if (!unknownState.ok)
      expect(unknownState.violation).toMatchObject({
        field: "sensitiveScan.state",
        reason: "unknown_state",
      });
  });

  it("passed 必须 findingCount=0", () => {
    const checked = validateDiagnosticsRequest(
      body({ sensitiveScan: { state: "passed", scannerVersion: "s", findingCount: 1 } }),
      1024,
    );
    expect(checked.ok).toBe(false);
    if (checked.ok) return;
    expect(checked.violation).toMatchObject({
      code: "EC-55",
      field: "sensitiveScan.findingCount",
      reason: "sensitive_finding",
    });
  });

  it("skipped 允许命中数 > 0（端侧跳过扫描）", () => {
    const checked = validateDiagnosticsRequest(
      body({ sensitiveScan: { state: "skipped", scannerVersion: "s", findingCount: 3 } }),
      1024,
    );
    expect(checked.ok).toBe(true);
  });

  it("scannerVersion 超长 → EC-55 length", () => {
    const checked = validateDiagnosticsRequest(
      body({ sensitiveScan: { state: "passed", scannerVersion: "s".repeat(65), findingCount: 0 } }),
      1024,
    );
    expect(checked.ok).toBe(false);
    if (checked.ok) return;
    expect(checked.violation).toMatchObject({
      field: "sensitiveScan.scannerVersion",
      reason: "length",
    });
  });
});
