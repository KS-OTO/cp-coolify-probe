import { describe, expect, it, mock } from "bun:test";

// 该文件只验证入参校验；mock 鉴权守卫避免 import 期构建 better-auth 实例并连真实 DB。
mock.module("@/lib/auth/admin-action-guard", () => ({
  requireSensitiveAdmin: async () => ({ ok: false, error: { code: "UNAUTHORIZED" } }),
}));
mock.module("@/lib/auth/guards", () => ({
  requireAdminWithSession: async () => ({ ok: false, error: { code: "UNAUTHORIZED" } }),
}));
mock.module("@/data/storage-backends", () => ({
  recordStorageBackendTestResult: async () => undefined,
  getStorageBackendConnection: async () => null,
}));

const { adminTestStorageBackend } = await import("./storage-test-action");

describe("adminTestStorageBackend validation", () => {
  it("非法入参在鉴权前拒绝", async () => {
    await expect(adminTestStorageBackend({})).resolves.toMatchObject({
      ok: false,
      error: { code: "VALIDATION_ERROR" },
    });
  });
});
