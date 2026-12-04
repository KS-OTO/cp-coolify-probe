/**
 * 诊断包上传处理器单测（P3-03 / APP API-79）。
 *
 * 存储、台账、开关、审计、对象读取全部替身；用例只锁契约行为：
 * 通道默认关闭、只回直传表单、体积/格式错误码、1 次每分钟、7 天幂等与回放核验。
 */
import "@orpc/openapi/extensions/route";
import { call, os } from "@orpc/server";

import { beforeEach, describe, expect, it, mock } from "bun:test";

import type { DiagnosticBundleRecord } from "@/data/diagnostic-bundles";

/** 台账替身 */
const dal = {
  find: mock(async (): Promise<DiagnosticBundleRecord | null> => null),
  create: mock(async (): Promise<DiagnosticBundleRecord> => {
    throw new Error("create 未配置");
  }),
  mark: mock(async (): Promise<void> => undefined),
};

mock.module("@/data/diagnostic-bundles", () => ({
  findDiagnosticBundle: dal.find,
  createDiagnosticBundle: dal.create,
  markDiagnosticBundle: dal.mark,
}));

/** 开关替身 */
const flags = { enabled: true, throws: false };

mock.module("@/data/feature-flags", () => ({
  readBooleanFeatureFlags: async () => {
    if (flags.throws) throw new Error("db down");
    return { diagnosticsUploadEnabled: flags.enabled };
  },
}));

/** 审计替身 */
const audit = { record: mock(async () => undefined) };

mock.module("@/data/audit-logs", () => ({ recordAuditEvent: audit.record }));

/** 存储替身 */
const store = {
  presignPost: mock(() => ({
    url: "https://storage.test/diagnostics/dev_01/diag_01.zip",
    fields: { "x-amz-signature": "sig" },
    expiresAt: "2026-11-20T10:15:00.000Z",
  })),
  presignGet: mock(() => "https://storage.test/get/diag_01"),
  deleteObject: mock(async () => undefined),
  hasPresignPost: true,
};

mock.module("@/lib/storage/registry", () => ({
  resolveScopeDriver: () => {
    const driver: Record<string, unknown> = {
      presignGet: store.presignGet,
      deleteObject: store.deleteObject,
    };
    if (store.hasPresignPost) driver.presignPost = store.presignPost;
    return driver;
  },
}));

/** 对象读取替身 */
const objectRead = { bytes: null as Uint8Array | null, throws: false };

mock.module("@/lib/storage/object-read", () => ({
  readStoredObject: async () => {
    if (objectRead.throws) throw new Error("storage 503");
    return objectRead.bytes;
  },
}));

/** 设备通道中间件替身 */
mock.module("@/extensions/internal/devices/middleware", () => ({
  deviceAuthMiddleware: os
    .$context()
    .middleware(async ({ context, next }) => next({ context: { ...context, device: context.device } })),
}));

const { diagnosticsProcedures, resetDiagnosticsRateLimits } = await import("./procedures");
const { DIAGNOSTICS_MAX_BYTES_DEFAULT } = await import("@/lib/contract/diagnostics");

/** 组装上下文 */
function makeContext(deviceId = "dev_01") {
  return {
    headers: new Headers(),
    resHeaders: new Headers(),
    ip: "10.0.0.1",
    requestId: "req_diag",
    user: null,
    authType: "device" as const,
    device: { deviceId, accountId: "acc_01" },
    app: null,
  };
}

/** 合法请求体 */
function body(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    bundleSha256: "a".repeat(64),
    sizeBytes: 4096,
    includesLogs: true,
    bundleVersion: "1",
    sensitiveScan: { state: "passed", scannerVersion: "scan-1", findingCount: 0 },
    ...overrides,
  };
}

/** 台账记录 */
function record(overrides: Partial<DiagnosticBundleRecord> = {}): DiagnosticBundleRecord {
  return {
    id: "diag_01",
    deviceId: "dev_01",
    accountId: "acc_01",
    bundleSha256: "a".repeat(64),
    sizeBytes: 4096,
    includesLogs: true,
    bundleVersion: "1",
    sensitiveScanState: "passed",
    scannerVersion: "scan-1",
    findingCount: 0,
    status: "awaiting_upload",
    storageKey: "diagnostics/dev_01/diag_01.zip",
    createdAt: new Date("2026-11-20T10:00:00.000Z"),
    verifiedAt: null,
    ...overrides,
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

beforeEach(() => {
  resetDiagnosticsRateLimits();
  flags.enabled = true;
  flags.throws = false;
  store.hasPresignPost = true;
  objectRead.bytes = new Uint8Array(4096);
  objectRead.throws = false;
  dal.find.mockReset();
  dal.find.mockImplementation(async () => null);
  dal.create.mockReset();
  dal.create.mockImplementation(async () => record());
  dal.mark.mockReset();
  dal.mark.mockImplementation(async () => undefined);
  audit.record.mockReset();
  store.presignPost.mockReset();
  store.presignPost.mockImplementation(() => ({
    url: "https://storage.test/diagnostics/dev_01/diag_01.zip",
    fields: { "x-amz-signature": "sig" },
    expiresAt: "2026-11-20T10:15:00.000Z",
  }));
  store.deleteObject.mockReset();
  store.deleteObject.mockImplementation(async () => undefined);
  store.presignGet.mockReset();
  store.presignGet.mockImplementation(() => "https://storage.test/get/diag_01");
});

describe("通道开关", () => {
  it("关闭时 404 EC-89，且不读台账", async () => {
    flags.enabled = false;
    const code = await codeOf(call(diagnosticsProcedures.uploadBundle, body(), { context: makeContext() }));
    expect(code).toBe("EC-89");
    expect(dal.find).not.toHaveBeenCalled();
  });

  it("开关读取失败也视为关闭（失败不放开）", async () => {
    flags.throws = true;
    const code = await codeOf(call(diagnosticsProcedures.uploadBundle, body(), { context: makeContext() }));
    expect(code).toBe("EC-89");
  });
});

describe("首次上传", () => {
  it("建单并回直传表单（不内联包内容）", async () => {
    const context = makeContext();
    const result = (await call(diagnosticsProcedures.uploadBundle, body(), { context })) as {
      uploadId: string;
      status: string;
      replayed: boolean;
      upload: { method: string; maxBytes: number; url: string };
      storageUrl: string | null;
    };

    expect(result.uploadId.startsWith("diag_")).toBe(true);
    expect(result.status).toBe("awaiting_upload");
    expect(result.replayed).toBe(false);
    expect(result.upload.method).toBe("post_policy");
    expect(result.upload.maxBytes).toBe(DIAGNOSTICS_MAX_BYTES_DEFAULT);
    expect(result.storageUrl).toBeNull();
    expect(store.presignPost).toHaveBeenCalledTimes(1);
    expect(store.presignPost.mock.calls[0]?.[0]).toMatchObject({
      maxBytes: DIAGNOSTICS_MAX_BYTES_DEFAULT,
      expiresInSeconds: 900,
    });
    expect(audit.record).toHaveBeenCalledTimes(1);
    const entry = audit.record.mock.calls[0]?.[0] as { metadata?: Record<string, unknown> } | undefined;
    expect(entry?.metadata).toMatchObject({
      replayed: false,
      sizeBytes: 4096,
    });
  });

  it("驱动不支持 presignPost → 503 EC-901", async () => {
    store.hasPresignPost = false;
    const code = await codeOf(call(diagnosticsProcedures.uploadBundle, body(), { context: makeContext() }));
    expect(code).toBe("EC-901");
  });

  it("含日志且自检 skipped → warnings scan_skipped", async () => {
    dal.create.mockImplementation(async () => record({ sensitiveScanState: "skipped", findingCount: 2 }));
    const result = (await call(
      diagnosticsProcedures.uploadBundle,
      body({ sensitiveScan: { state: "skipped", scannerVersion: "s", findingCount: 2 } }),
      { context: makeContext() },
    )) as { warnings?: string[] };
    expect(result.warnings).toEqual(["scan_skipped"]);
  });
});

describe("校验与频控", () => {
  it("体积超上界 → EC-76", async () => {
    const code = await codeOf(
      call(diagnosticsProcedures.uploadBundle, body({ sizeBytes: DIAGNOSTICS_MAX_BYTES_DEFAULT + 1 }), {
        context: makeContext(),
      }),
    );
    expect(code).toBe("EC-76");
  });

  it("摘要非法 → EC-55", async () => {
    const code = await codeOf(
      call(diagnosticsProcedures.uploadBundle, body({ bundleSha256: "XYZ" }), {
        context: makeContext(),
      }),
    );
    expect(code).toBe("EC-55");
  });

  it("1 次每分钟：第二次 429 且带 retry-after", async () => {
    await call(diagnosticsProcedures.uploadBundle, body(), { context: makeContext() });
    const second = makeContext();
    const code = await codeOf(call(diagnosticsProcedures.uploadBundle, body(), { context: second }));
    expect(code).toBe("RATE_LIMITED");
    expect(second.resHeaders.get("retry-after")).not.toBeNull();
  });
});

describe("7 天幂等与回放核验", () => {
  it("已有 available 记录 → replayed=true 且回 24h 下载地址", async () => {
    dal.find.mockImplementation(async () => record({ status: "available" }));
    const result = (await call(diagnosticsProcedures.uploadBundle, body(), {
      context: makeContext(),
    })) as { replayed: boolean; storageUrl: string | null; status: string };

    expect(result.replayed).toBe(true);
    expect(result.status).toBe("available");
    expect(result.storageUrl).toBe("https://storage.test/get/diag_01");
    expect(dal.create).not.toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledTimes(1);
  });

  it("回放时对象核验通过 → 标记 available", async () => {
    const bytes = new Uint8Array(4096);
    objectRead.bytes = bytes;
    const digest = new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
    dal.find.mockImplementation(async () => record({ bundleSha256: digest }));
    const result = (await call(diagnosticsProcedures.uploadBundle, body(), {
      context: makeContext(),
    })) as { replayed: boolean; status: string };

    expect(result.replayed).toBe(true);
    expect(result.status).toBe("available");
    expect(dal.mark).toHaveBeenCalledWith(expect.objectContaining({ status: "available" }));
    expect(audit.record.mock.calls[0]?.[0]).toMatchObject({ summary: "诊断包回放" });
  });

  it("回放时字节数不符 → 删对象、标记 rejected、回 409 EC-904", async () => {
    dal.find.mockImplementation(async () => record());
    objectRead.bytes = new Uint8Array(16);
    const code = await codeOf(call(diagnosticsProcedures.uploadBundle, body(), { context: makeContext() }));

    expect(code).toBe("EC-904");
    expect(store.deleteObject).toHaveBeenCalledWith("diagnostics/dev_01/diag_01.zip");
    expect(dal.mark).toHaveBeenCalledWith(expect.objectContaining({ status: "rejected" }));
  });

  it("回放时对象缺失 → 409 EC-904 且不标记 available", async () => {
    dal.find.mockImplementation(async () => record());
    objectRead.bytes = null;
    const code = await codeOf(call(diagnosticsProcedures.uploadBundle, body(), { context: makeContext() }));
    expect(code).toBe("EC-904");
    expect(dal.mark).not.toHaveBeenCalledWith(expect.objectContaining({ status: "available" }));
  });

  it("已 rejected 的幂等键 → 直接 409 EC-904", async () => {
    dal.find.mockImplementation(async () => record({ status: "rejected" }));
    const code = await codeOf(call(diagnosticsProcedures.uploadBundle, body(), { context: makeContext() }));
    expect(code).toBe("EC-904");
  });
});
