/**
 * 反馈域处理器单测（P3-04 / APP API-48）。
 *
 * 台账全部替身：用例锁契约行为——幂等重放、诊断通道门禁、诊断包归属、
 * 两级频控（分钟 `RATE_LIMITED` / 日 `EC-62`）与账号通道声明要求。
 */
import "@orpc/openapi/extensions/route";
import { call, os } from "@orpc/server";

import { beforeEach, describe, expect, it, mock } from "bun:test";

import type { FeedbackRecord } from "@/data/app-feedback";

/** 反馈台账替身 */
const dal = {
  read: mock(async (): Promise<FeedbackRecord | null> => null),
  create: mock(async (input: { id: string; deviceId: string }) => record({ id: input.id })),
  countSince: mock(async (): Promise<number> => 0),
};

/** 落库记录 */
function record(overrides: Partial<FeedbackRecord> = {}): FeedbackRecord {
  return {
    id: "fb_01",
    deviceId: "dev_01",
    accountId: null,
    clientFeedbackId: CLIENT_ID,
    category: "bug",
    content: "点击「设置」后闪退",
    contactEmail: null,
    page: "/settings",
    includeDiagnostics: false,
    diagnosticBundleId: null,
    traceId: null,
    appVersion: "2.0.0+20100",
    os: "Android 14",
    locale: "zh-CN",
    status: "received",
    createdAt: new Date("2026-11-21T02:00:00.000Z"),
    ...overrides,
  } as FeedbackRecord;
}

mock.module("@/data/app-feedback", () => ({
  readFeedbackByClientId: dal.read,
  createFeedback: dal.create,
  countFeedbackSince: dal.countSince,
}));

/** 诊断包台账替身 */
const bundles = { found: true };

mock.module("@/data/diagnostic-bundles", () => ({
  readDiagnosticBundle: async () => (bundles.found ? { id: "diag_01", deviceId: "dev_01" } : null),
}));

/** 诊断通道开关替身 */
const diagnostics = { enabled: true };

mock.module("@/extensions/internal/diagnostics/procedures", () => ({
  diagnosticsUploadEnabled: async () => diagnostics.enabled,
}));

mock.module("@/extensions/internal/devices/middleware", () => ({
  deviceOrAccountAuthMiddleware: os
    .$context()
    .middleware(async ({ context, next }) =>
      next({ context: { ...context, device: context.device, app: context.app } }),
    ),
}));

const { submitFeedback, resetFeedbackRateLimits } = await import("./procedures");
const { FEEDBACK_DAILY_MAX } = await import("@/lib/contract/feedback");

/** 幂等键（UUIDv7） */
const CLIENT_ID = "018f8b7c-1a2b-7c3d-8e4f-0123456789ab";

/** 合法请求体 */
function body(overrides: Record<string, unknown> = {}) {
  return {
    clientFeedbackId: CLIENT_ID,
    category: "bug",
    content: "点击「设置」后闪退",
    page: "/settings",
    includeDiagnostics: false,
    appVersion: "2.0.0+20100",
    os: "Android 14",
    locale: "zh-CN",
    ...overrides,
  };
}

/** 设备通道上下文 */
function deviceContext(accountId: string | null = null) {
  return {
    headers: new Headers(),
    resHeaders: new Headers(),
    ip: "10.0.0.2",
    requestId: "req_fb",
    user: null,
    authType: "device" as const,
    device: { deviceId: "dev_01", accountId },
    app: null,
  };
}

/** 账号通道上下文 */
function accountContext(deviceId: string | null) {
  return {
    ...deviceContext(),
    authType: "app" as const,
    device: null,
    app: { userId: "u-01", deviceId },
  };
}

/** 取错误码 */
async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return (error as { code?: string }).code ?? "unknown";
  }
  throw new Error("预期抛错但成功返回");
}

/** 取错误数据 */
async function dataOf(promise: Promise<unknown>): Promise<Record<string, unknown>> {
  try {
    await promise;
  } catch (error) {
    return ((error as { data?: Record<string, unknown> }).data ?? {}) as Record<string, unknown>;
  }
  throw new Error("预期抛错但成功返回");
}

beforeEach(() => {
  resetFeedbackRateLimits();
  diagnostics.enabled = true;
  bundles.found = true;
  dal.read.mockReset();
  dal.read.mockImplementation(async () => null);
  dal.countSince.mockReset();
  dal.countSince.mockImplementation(async () => 0);
  dal.create.mockReset();
  dal.create.mockImplementation(async (input: { id: string }) => record({ id: input.id }));
});

describe("API-48 提交反馈", () => {
  it("成功落库：回 received 与 devices 归属，未附带诊断", async () => {
    const result = await call(submitFeedback, body(), { context: deviceContext("u-01") });

    expect(result.status).toBe("received");
    expect(result.replayed).toBe(false);
    expect(result.diagnosticsIncluded).toBe(false);
    expect(result.feedbackId).toStartWith("fb_");
    expect(result.createdAt).toBe("2026-11-21T02:00:00.000Z");

    const calls = dal.create.mock.calls as unknown as Array<
      [{ deviceId: string; accountId: string | null; includeDiagnostics: boolean; page: string }]
    >;
    expect(calls[0]?.[0]).toMatchObject({
      deviceId: "dev_01",
      accountId: "u-01",
      includeDiagnostics: false,
      page: "/settings",
    });
  });

  it("24h 幂等重放：回同一 feedbackId 且 replayed=true，不重复落库", async () => {
    dal.read.mockImplementation(async () => record({ id: "fb_existing" }));

    const result = await call(submitFeedback, body(), { context: deviceContext() });

    expect(result.feedbackId).toBe("fb_existing");
    expect(result.replayed).toBe(true);
    expect(dal.create.mock.calls).toHaveLength(0);
  });

  it("幂等查询落在 24h 窗口内（since=now-24h）", async () => {
    await call(submitFeedback, body(), { context: deviceContext() });
    const calls = dal.read.mock.calls as unknown as Array<[{ since: Date; clientFeedbackId: string }]>;
    const since = calls[0]?.[0].since;
    expect(calls[0]?.[0].clientFeedbackId).toBe(CLIENT_ID);
    expect(Date.now() - (since?.getTime() ?? 0)).toBeGreaterThan(23 * 60 * 60 * 1000);
  });

  it("缺 includeDiagnostics → 400 EC-54 且字段指向该键", async () => {
    const promise = call(submitFeedback, body({ includeDiagnostics: undefined }), { context: deviceContext() });
    expect(await codeOf(promise)).toBe("EC-54");
    expect((await dataOf(promise)).field).toBe("includeDiagnostics");
  });

  it("诊断通道关闭且 includeDiagnostics=true → 400 EC-54（reason=diagnostics_disabled）", async () => {
    diagnostics.enabled = false;
    const promise = call(submitFeedback, body({ includeDiagnostics: true, diagnosticBundleId: "diag_01" }), {
      context: deviceContext(),
    });
    expect(await codeOf(promise)).toBe("EC-54");
    expect((await dataOf(promise)).reason).toBe("diagnostics_disabled");
  });

  it("includeDiagnostics=true 缺 diagnosticBundleId → 400 EC-54", async () => {
    const error = await codeOf(call(submitFeedback, body({ includeDiagnostics: true }), { context: deviceContext() }));
    expect(error).toBe("EC-54");
  });

  it("诊断包不属本设备 → 422 EC-55（field=diagnosticBundleId）", async () => {
    bundles.found = false;
    const promise = call(submitFeedback, body({ includeDiagnostics: true, diagnosticBundleId: "diag_other" }), {
      context: deviceContext(),
    });
    expect(await codeOf(promise)).toBe("EC-55");
    expect((await dataOf(promise)).field).toBe("diagnosticBundleId");
    expect(dal.create.mock.calls).toHaveLength(0);
  });

  it("正文超 1000 字 → 422 EC-55（field=content）", async () => {
    const promise = call(submitFeedback, body({ content: "x".repeat(1001) }), {
      context: deviceContext(),
    });
    expect(await codeOf(promise)).toBe("EC-55");
    expect((await dataOf(promise)).field).toBe("content");
  });

  it("站内跳转非法（协议相对）→ 422 EC-55（field=page）", async () => {
    const promise = call(submitFeedback, body({ page: "//evil.example" }), { context: deviceContext() });
    expect(await codeOf(promise)).toBe("EC-55");
    expect((await dataOf(promise)).field).toBe("page");
  });

  it("日限额用尽 → 429 EC-62 带 retry-after", async () => {
    dal.countSince.mockImplementation(async () => FEEDBACK_DAILY_MAX);
    const context = deviceContext();

    const promise = call(submitFeedback, body(), { context });
    expect(await codeOf(promise)).toBe("EC-62");
    expect(context.resHeaders.get("retry-after")).not.toBeNull();
    expect(dal.create.mock.calls).toHaveLength(0);
  });

  it("分钟频控（3 次/分钟）→ 429 RATE_LIMITED 带 retry-after", async () => {
    for (let index = 0; index < 3; index += 1) {
      await call(submitFeedback, body(), { context: deviceContext() });
    }
    const context = deviceContext();
    const promise = call(submitFeedback, body(), { context });
    expect(await codeOf(promise)).toBe("RATE_LIMITED");
    expect(context.resHeaders.get("retry-after")).not.toBeNull();
  });

  it("账号通道未声明 deviceId → 403 EC-29（reason=device_claim_missing）", async () => {
    const promise = call(submitFeedback, body(), { context: accountContext(null) });
    expect(await codeOf(promise)).toBe("EC-29");
    expect((await dataOf(promise)).reason).toBe("device_claim_missing");
  });

  it("账号通道带 deviceId → 落库带账号归属", async () => {
    await call(submitFeedback, body(), { context: accountContext("dev_09") });
    const calls = dal.create.mock.calls as unknown as Array<[{ deviceId: string; accountId: string }]>;
    expect(calls[0]?.[0]).toMatchObject({ deviceId: "dev_09", accountId: "u-01" });
  });
});
