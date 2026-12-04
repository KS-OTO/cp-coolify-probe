import { describe, expect, it, mock } from "bun:test";

// 纯函数测试：避免通过 guards/auth 顶层初始化真实 DB（该模块在 import 期
// 触发 better-auth 实例构建与 oauth_providers 查询）。
mock.module("@/lib/auth/guards", () => ({
  requireAdminWithSession: async () => ({ ok: false, error: { code: "UNAUTHORIZED" } }),
}));
mock.module("@/data/storage-backends", () => ({
  getStorageBackendConnection: async () => null,
}));

const { mapStorageFailure, probeStorageRoundTrip, toTestMessage } = await import("./storage-settings-support");

describe("storage-settings-support", () => {
  it("错误码映射稳定且不泄露内部细节", () => {
    expect(mapStorageFailure("STORAGE_CONFIG_INVALID：x")).toMatchObject({
      ok: false,
      error: { code: "VALIDATION_ERROR" },
    });
    expect(mapStorageFailure("SECRET_REQUIRED")).toMatchObject({
      ok: false,
      error: { code: "VALIDATION_ERROR" },
    });
    expect(mapStorageFailure("STORAGE_BACKEND_IN_USE")).toMatchObject({
      ok: false,
      error: { code: "CONFLICT" },
    });
    expect(mapStorageFailure("STORAGE_BACKEND_NOT_FOUND")).toMatchObject({
      ok: false,
      error: { code: "NOT_FOUND" },
    });
    expect(mapStorageFailure("STORAGE_SECRET_DECRYPT_FAILED：x")).toMatchObject({
      ok: false,
      error: { code: "STORAGE_UNAVAILABLE" },
    });
    expect(mapStorageFailure("STORAGE_CREDENTIALS_KEY is not set")).toMatchObject({
      ok: false,
      error: { code: "STORAGE_UNAVAILABLE" },
    });
    expect(mapStorageFailure("boom")).toMatchObject({
      ok: false,
      error: { code: "INTERNAL_ERROR" },
    });
  });

  it("OSS 公开域名误填 S3 Endpoint → 保留可执行详情", () => {
    const result = mapStorageFailure(
      "STORAGE_CONFIG_INVALID：阿里云 OSS 公开访问域名不能使用 S3 Endpoint，请填原生域名 https://b.oss-cn-chengdu.aliyuncs.com 或 CDN 域名",
    );
    expect(result).toMatchObject({ ok: false, error: { code: "VALIDATION_ERROR" } });
    expect(result.ok === false && result.error.message).toContain("原生域名");
    expect(result.ok === false && result.error.message).not.toContain("STORAGE_CONFIG_INVALID");
  });

  it("连接测试错误：保留探针中文文案，其余底层错误映射为可执行提示", () => {
    expect(toTestMessage(new Error("公开读取失败（HTTP 403）：公开访问域名不可匿名读取"))).toContain("公开读取失败");
    expect(toTestMessage(new Error("Put public object acl is not allowed"))).toContain("阻止公共访问");
    expect(toTestMessage(new Error("some unknown error"))).toBe("some unknown error");
    expect(toTestMessage("not-an-error")).toBe("连接失败");
  });

  it("公开读探针携带 Referer（COS/OSS 防盗链常拒绝空 Referer）", async () => {
    const previousFetch = globalThis.fetch;
    const previousSite = process.env.NEXT_PUBLIC_SITE_URL;
    process.env.NEXT_PUBLIC_SITE_URL = "https://app.example.com";
    const calls: Array<{ url: string; referer?: string }> = [];
    globalThis.fetch = mock(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({
        url: String(url),
        referer: (init?.headers as Record<string, string> | undefined)?.Referer,
      });
      return { ok: true, status: 200 };
    }) as unknown as typeof fetch;
    const driver = {
      name: "probe",
      putObject: async () => undefined,
      deleteObject: async () => undefined,
      publicUrl: (key: string) => `https://cdn.example.com/${key}`,
      presignGet: (key: string) => `https://bucket.example.com/${key}?sig=x`,
      presignPost: () => {
        throw new Error("unused");
      },
    };
    try {
      await probeStorageRoundTrip(driver, "probe/health/check.txt", true);
      expect(calls).toHaveLength(2);
      expect(calls[1]).toMatchObject({
        url: "https://cdn.example.com/probe/health/check.txt",
        referer: "https://app.example.com",
      });
    } finally {
      globalThis.fetch = previousFetch;
      if (previousSite === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
      else process.env.NEXT_PUBLIC_SITE_URL = previousSite;
    }
  });
});
