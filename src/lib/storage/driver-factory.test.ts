/**
 * 驱动工厂测试：后端运行时配置 → S3 驱动（endpoint/公开基址/寻址方式）。
 */
import { describe, expect, it } from "bun:test";

import type { StorageBackendRuntimeConfig } from "./config";
import { createStorageDriverFromBackend } from "./driver-factory";

const SECRET = ["sk", "fixture"].join("");

/** 运行时配置基线（腾讯云 COS） */
function runtime(overrides: Partial<StorageBackendRuntimeConfig> = {}): StorageBackendRuntimeConfig {
  return {
    id: "b1",
    provider: "tencent-cos",
    endpoint: "https://ignored.example.com",
    region: "ap-chengdu",
    bucket: "bkt-1",
    accessKeyId: "ak-fixture",
    secretAccessKey: SECRET,
    publicBaseUrl: null,
    addressing: "auto",
    ...overrides,
  };
}

describe("createStorageDriverFromBackend", () => {
  it("COS 预设 → 强制 virtual-hosted endpoint 作为公开基址", () => {
    const driver = createStorageDriverFromBackend(runtime());
    expect(driver.name).toBe("b1");
    expect(driver.publicUrl("avatars/u1/a.webp")).toBe("https://bkt-1.cos.ap-chengdu.myqcloud.com/avatars/u1/a.webp");
  });

  it("显式 publicBaseUrl 覆盖推导值", () => {
    const driver = createStorageDriverFromBackend(runtime({ publicBaseUrl: "https://cdn.example.com/" }));
    expect(driver.publicUrl("avatars/u1/a.webp")).toBe("https://cdn.example.com/avatars/u1/a.webp");
  });

  it("标准 S3 path-style → 公开基址追加 bucket", () => {
    const driver = createStorageDriverFromBackend(
      runtime({
        provider: "s3-compatible",
        endpoint: "http://127.0.0.1:9000/",
        region: "us-east-1",
        bucket: "my-bucket",
        addressing: "path",
      }),
    );
    expect(driver.publicUrl("docs/u1/a.pdf")).toBe("http://127.0.0.1:9000/my-bucket/docs/u1/a.pdf");
  });

  it("标准 S3 virtual-hosted 且 endpoint 不含 bucket → 主机名前缀", () => {
    const driver = createStorageDriverFromBackend(
      runtime({
        provider: "s3-compatible",
        endpoint: "https://s3.example.com",
        region: "us-east-1",
        bucket: "my-bucket",
        addressing: "virtual-hosted",
      }),
    );
    expect(driver.publicUrl("docs/u1/a.pdf")).toBe("https://my-bucket.s3.example.com/docs/u1/a.pdf");
  });
});
