/**
 * 平台预设测试（issue #179）：endpoint 生成、规范化与公开基址推导。
 */
import { describe, expect, it } from "bun:test";

import {
  storageAddressingValues as schemaAddressingValues,
  storageProviderValues as schemaProviderValues,
} from "@/db/schema/storage-backends";

import {
  assertPublicBaseNotClientEndpoint,
  buildProviderEndpoint,
  buildProviderPublicBase,
  isStorageAddressing,
  isStorageProvider,
  normalizeStorageBucket,
  normalizeStorageEndpoint,
  normalizeStorageRegion,
  resolveBackendClientEndpoint,
  resolveBackendEndpoint,
  resolveBackendPublicBase,
  STORAGE_ADDRESSING_VALUES,
  STORAGE_PROVIDER_VALUES,
} from "./provider-presets";

describe("平台常量", () => {
  it("与 DB schema 白名单同源", () => {
    expect([...STORAGE_PROVIDER_VALUES]).toEqual([...schemaProviderValues]);
    expect([...STORAGE_ADDRESSING_VALUES]).toEqual([...schemaAddressingValues]);
  });

  it("类型守卫只接受白名单值", () => {
    expect(isStorageProvider("tencent-cos")).toBe(true);
    expect(isStorageProvider("minio")).toBe(false);
    expect(isStorageAddressing("virtual-hosted")).toBe(true);
    expect(isStorageAddressing("hosted")).toBe(false);
  });
});

describe("normalizeStorageEndpoint", () => {
  it("去尾斜杠并保留 path-style 前缀", () => {
    expect(normalizeStorageEndpoint("https://cos.example.com/")).toBe("https://cos.example.com");
    expect(normalizeStorageEndpoint(" http://127.0.0.1:9000/base/ ")).toBe("http://127.0.0.1:9000/base");
  });

  it("拒绝空值、非 http(s)、凭据、查询串与畸形 URL", () => {
    for (const bad of [
      "",
      "ftp://example.com",
      "https://user:pass@example.com",
      "https://example.com?x=1",
      "https://example.com#frag",
      "http://169.254.169.254/latest/meta-data",
      "http://metadata.google.internal./latest",
      "http://[::ffff:169.254.169.254]/latest",
      "http://[fd00:ec2::254]/latest",
      "not-a-url",
    ]) {
      expect(() => normalizeStorageEndpoint(bad)).toThrow(/STORAGE_CONFIG_INVALID/);
    }
  });
});

describe("bucket / region 校验", () => {
  it("去空白并接受常见字符", () => {
    expect(normalizeStorageBucket(" bkt-01 ")).toBe("bkt-01");
    expect(normalizeStorageRegion(" ap-chengdu ")).toBe("ap-chengdu");
  });

  it("拒绝空值/斜杠/非法字符", () => {
    for (const bad of ["", "a/b", ".hidden", "bkt with space"]) {
      expect(() => normalizeStorageBucket(bad)).toThrow(/STORAGE_CONFIG_INVALID/);
    }
    for (const bad of ["", "AP-Chengdu", "a/b", "-x"]) {
      expect(() => normalizeStorageRegion(bad)).toThrow(/STORAGE_CONFIG_INVALID/);
    }
  });
});

describe("resolveBackendEndpoint", () => {
  it("腾讯云 COS → virtual-hosted myqcloud 域名", () => {
    expect(
      resolveBackendEndpoint({
        provider: "tencent-cos",
        bucket: "dl-img-1250000000",
        region: "ap-chengdu",
        endpoint: "https://ignored.example.com",
      }),
    ).toBe("https://dl-img-1250000000.cos.ap-chengdu.myqcloud.com");
  });

  it("阿里云 OSS → S3 兼容 virtual-hosted 域名", () => {
    expect(buildProviderEndpoint("aliyun-oss", "oss-bkt", "cn-hangzhou")).toBe(
      "https://oss-bkt.s3.oss-cn-hangzhou.aliyuncs.com",
    );
  });

  it("标准 S3 兼容 → 使用提供的 endpoint（规范化）", () => {
    expect(
      resolveBackendEndpoint({
        provider: "s3-compatible",
        bucket: "my-bucket",
        region: "us-east-1",
        endpoint: "http://127.0.0.1:9000/",
      }),
    ).toBe("http://127.0.0.1:9000");
  });

  it("标准 S3 兼容缺 endpoint → fail-fast", () => {
    expect(() =>
      resolveBackendEndpoint({
        provider: "s3-compatible",
        bucket: "my-bucket",
        region: "us-east-1",
      }),
    ).toThrow(/s3-compatible 必须提供 endpoint/);
  });
});

describe("resolveBackendPublicBase", () => {
  it("显式 publicBaseUrl 优先并规范化", () => {
    expect(
      resolveBackendPublicBase({
        provider: "tencent-cos",
        bucket: "bkt-1",
        region: "ap-chengdu",
        publicBaseUrl: "https://cdn.example.com/",
      }),
    ).toBe("https://cdn.example.com");
  });

  it("virtual-hosted endpoint 直接作为公开基址", () => {
    expect(
      resolveBackendPublicBase({
        provider: "tencent-cos",
        bucket: "bkt-1",
        region: "ap-chengdu",
        addressing: "virtual-hosted",
      }),
    ).toBe("https://bkt-1.cos.ap-chengdu.myqcloud.com");
  });

  it("阿里云 OSS 缺省公开基址为原生域名而非 S3 Endpoint", () => {
    expect(
      resolveBackendPublicBase({
        provider: "aliyun-oss",
        bucket: "dl-img-01-cn-dev",
        region: "cn-chengdu",
        addressing: "virtual-hosted",
      }),
    ).toBe("https://dl-img-01-cn-dev.oss-cn-chengdu.aliyuncs.com");
    expect(buildProviderPublicBase("aliyun-oss", "oss-bkt", "cn-hangzhou")).toBe(
      "https://oss-bkt.oss-cn-hangzhou.aliyuncs.com",
    );
  });

  it("path-style 追加 bucket；auto 按主机名推断", () => {
    expect(
      resolveBackendPublicBase({
        provider: "s3-compatible",
        bucket: "my-bucket",
        region: "us-east-1",
        endpoint: "http://127.0.0.1:9000",
        addressing: "path",
      }),
    ).toBe("http://127.0.0.1:9000/my-bucket");
    expect(
      resolveBackendPublicBase({
        provider: "s3-compatible",
        bucket: "my-bucket",
        region: "us-east-1",
        endpoint: "http://127.0.0.1:9000",
      }),
    ).toBe("http://127.0.0.1:9000/my-bucket");
  });

  it("OSS 公开基址误填 S3 Endpoint 时拒绝并给出原生域名", () => {
    expect(() =>
      assertPublicBaseNotClientEndpoint({
        provider: "aliyun-oss",
        bucket: "oss-bkt",
        region: "cn-chengdu",
        publicBaseUrl: "https://oss-bkt.s3.oss-cn-chengdu.aliyuncs.com/",
      }),
    ).toThrow(/原生域名 https:\/\/oss-bkt\.oss-cn-chengdu\.aliyuncs\.com/);
    expect(() =>
      assertPublicBaseNotClientEndpoint({
        provider: "aliyun-oss",
        bucket: "oss-bkt",
        region: "cn-chengdu",
        publicBaseUrl: "https://cdn.example.com",
      }),
    ).not.toThrow();
    expect(() =>
      assertPublicBaseNotClientEndpoint({
        provider: "tencent-cos",
        bucket: "cos-bkt",
        region: "ap-chengdu",
        publicBaseUrl: "https://cos-bkt.cos.ap-chengdu.myqcloud.com",
      }),
    ).not.toThrow();
  });
});

describe("resolveBackendClientEndpoint", () => {
  it("virtual-hosted 且 endpoint 主机名不含 bucket → 前置 bucket", () => {
    expect(
      resolveBackendClientEndpoint({
        provider: "s3-compatible",
        bucket: "my-bucket",
        region: "us-east-1",
        endpoint: "https://s3.example.com",
        addressing: "virtual-hosted",
      }),
    ).toBe("https://my-bucket.s3.example.com");
  });

  it("path / auto 保持原 endpoint", () => {
    const target = {
      provider: "s3-compatible" as const,
      bucket: "my-bucket",
      region: "us-east-1",
      endpoint: "https://s3.example.com",
    };
    expect(resolveBackendClientEndpoint({ ...target, addressing: "path" })).toBe("https://s3.example.com");
    expect(resolveBackendClientEndpoint(target)).toBe("https://s3.example.com");
  });
});
