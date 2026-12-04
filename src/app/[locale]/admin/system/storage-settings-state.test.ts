import { describe, expect, it } from "bun:test";

import type { StorageAdminSettings } from "@/lib/storage/admin";

import { computeStorageStatus, computeUsedScopes, storageErrorMessage } from "./storage-settings-state";

const backend = {
  id: "b1",
  name: "COS",
  provider: "tencent-cos" as const,
  endpoint: "https://b1.cos.example.com",
  region: "ap-chengdu",
  bucket: "b1",
  accessKeyId: "ak",
  publicBaseUrl: "https://cdn.example.com",
  addressing: "virtual-hosted" as const,
  enabled: true,
  lastTestStatus: "success" as const,
  lastTestMessage: null,
  lastTestedAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  secretConfigured: true,
};

describe("storage-settings-state", () => {
  it("scope 使用映射按 backend 聚合", () => {
    const used = computeUsedScopes({
      "site-logo": "b1",
      avatar: "b1",
      document: null,
      diagnostics: "b2",
    });
    expect(used.get("b1")).toEqual(["site-logo", "avatar"]);
    expect(used.get("b2")).toEqual(["diagnostics"]);
  });

  it("路由失效/未测试状态判定", () => {
    const data: StorageAdminSettings = {
      masterEnabled: true,
      backends: [backend],
      routes: { "site-logo": null, avatar: "b1", document: null, diagnostics: null },
    };
    expect(computeStorageStatus(data, data.routes)).toEqual({ broken: false, untested: false });
    expect(computeStorageStatus({ ...data, backends: [{ ...backend, enabled: false }] }, data.routes)).toEqual({
      broken: true,
      untested: false,
    });
    expect(computeStorageStatus(data, { ...data.routes, avatar: "missing" })).toEqual({
      broken: true,
      untested: false,
    });
  });

  it("错误码本地化与冲突/存储详情", () => {
    const content = {
      errorValidation: "校验失败",
      errorConflict: "冲突",
      errorStorage: "存储不可用",
      errorUnknown: "未知",
    };
    expect(storageErrorMessage({ code: "VALIDATION_ERROR" }, content)).toBe("校验失败");
    expect(storageErrorMessage({ code: "CONFLICT", message: "占用" }, content)).toBe("冲突：占用");
    expect(storageErrorMessage({ code: "STORAGE_UNAVAILABLE", message: "403" }, content)).toBe("存储不可用：403");
    expect(storageErrorMessage(null, content)).toBe("未知");
  });
});
