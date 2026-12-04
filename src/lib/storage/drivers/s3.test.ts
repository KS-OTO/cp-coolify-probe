/**
 * S3 兼容存储驱动测试（monkey-patch Bun.S3Client，零网络）。
 *
 * 用户故事（#90 US-5）：env 配置块驱动 s3 写入/删除/公开 URL/预签名，
 * 配置缺失 fail-fast 且错误信息只含键名不含值。
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

import { createS3Driver, resolveS3ClientConfig } from "./s3";

const ENV = {
  STORAGE_COSIMG_TYPE: "s3",
  STORAGE_COSIMG_ENDPOINT: "https://cos.ap-chengdu.myqcloud.com",
  STORAGE_COSIMG_REGION: "ap-chengdu",
  STORAGE_COSIMG_BUCKET: "dl-img-01-cn-dev-1251596000",
  STORAGE_COSIMG_ACCESS_KEY: "ak-fixture",
  STORAGE_COSIMG_SECRET_KEY: "sk-fixture",
  STORAGE_COSIMG_PUBLIC_BASE_URL: "https://dl-img-01-cn-dev.api.18bit.cn/",
} as const;

/** 记录调用的伪 S3 客户端（校验驱动→SDK 的参数传递，不触网） */
const calls = {
  writes: [] as [string, Uint8Array, { type: string; acl?: string }][],
  deletes: [] as string[],
  presigns: [] as [string, Record<string, unknown>][],
};

const FakeS3Client = mock(function FakeS3Client(this: unknown, _options: unknown) {
  return {
    file(key: string) {
      return {
        write: (data: Uint8Array, options: { type: string; acl?: string }) => {
          calls.writes.push([key, data, options]);
          return Promise.resolve(key);
        },
        delete: () => {
          calls.deletes.push(key);
          return Promise.resolve(key);
        },
      };
    },
    presign: (key: string, options: Record<string, unknown>) => {
      calls.presigns.push([key, options]);
      return `https://presigned.example/${key}?X-Amz-Signature=abc`;
    },
  };
});

const originalClient = Bun.S3Client;

describe("s3 兼容存储驱动", () => {
  afterEach(() => {
    Bun.S3Client = originalClient;
    calls.writes.length = 0;
    calls.deletes.length = 0;
    calls.presigns.length = 0;
  });

  it("putObject 经 S3Client.file(key).write 透传字节与类型", async () => {
    Bun.S3Client = FakeS3Client as unknown as typeof Bun.S3Client;
    const driver = createS3Driver("cosimg", ENV);
    await driver.putObject("avatars/u1/a.webp", new Uint8Array([1, 2, 3]), "image/webp");
    expect(calls.writes).toHaveLength(1);
    const [key, data, options] = calls.writes[0]!;
    expect(key).toBe("avatars/u1/a.webp");
    expect(Buffer.from(data).toString()).toEqual("\u0001\u0002\u0003");
    expect(options).toEqual({ type: "image/webp" });
  });

  it("public scope 写入带 public-read ACL，presign scope 不带", async () => {
    Bun.S3Client = FakeS3Client as unknown as typeof Bun.S3Client;
    const driver = createS3Driver("cosimg", ENV);
    await driver.putObject("avatars/u1/pub.webp", new Uint8Array([4]), "image/webp", "public");
    await driver.putObject("bundles/u1/priv.zip", new Uint8Array([5]), "application/zip", "presign");
    expect(calls.writes.map((entry) => entry[2])).toEqual([
      { type: "image/webp", acl: "public-read" },
      { type: "application/zip" },
    ]);
  });

  it("deleteObject 透传键", async () => {
    Bun.S3Client = FakeS3Client as unknown as typeof Bun.S3Client;
    const driver = createS3Driver("cosimg", ENV);
    await driver.deleteObject("avatars/u1/b.webp");
    expect(calls.deletes).toEqual(["avatars/u1/b.webp"]);
  });

  it("publicUrl = 归一化 PUBLIC_BASE_URL（去尾斜杠）+ 键", () => {
    Bun.S3Client = FakeS3Client as unknown as typeof Bun.S3Client;
    const driver = createS3Driver("cosimg", ENV);
    expect(driver.publicUrl("avatars/u1/c.webp")).toBe("https://dl-img-01-cn-dev.api.18bit.cn/avatars/u1/c.webp");
  });

  it("presignGet 透传过期时间与 GET 方法", () => {
    Bun.S3Client = FakeS3Client as unknown as typeof Bun.S3Client;
    const driver = createS3Driver("cosimg", ENV);
    const url = driver.presignGet("docs/u1/d.pdf", 3600);
    expect(url).toContain("docs/u1/d.pdf");
    expect(calls.presigns[0]?.[1]).toEqual({ expiresIn: 3600, method: "GET" });
  });

  it("presignPost 产出 POST 表单（策略上界 = maxBytes，地址按 endpoint 形态拼接）", () => {
    Bun.S3Client = FakeS3Client as unknown as typeof Bun.S3Client;
    const driver = createS3Driver("cosimg", ENV);
    const form = driver.presignPost?.({
      key: "docs/u1/d.pdf",
      maxBytes: 2 * 1024 * 1024,
      expiresInSeconds: 900,
    });

    expect(form?.url).toBe("https://cos.ap-chengdu.myqcloud.com/dl-img-01-cn-dev-1251596000");
    expect(form?.fields["x-amz-credential"]).toContain("/ap-chengdu/s3/aws4_request");
    const policy = JSON.parse(Buffer.from(form!.fields.policy, "base64").toString("utf8")) as {
      conditions: unknown[];
    };
    expect(policy.conditions).toContainEqual(["content-length-range", 1, 2 * 1024 * 1024]);
  });

  it("缺 PUBLIC_BASE_URL 时 fail-fast（键名可见、值不出现）", () => {
    Bun.S3Client = FakeS3Client as unknown as typeof Bun.S3Client;
    const partial: Record<string, string> = { ...ENV };
    delete partial.STORAGE_COSIMG_PUBLIC_BASE_URL;
    expect(() => createS3Driver("cosimg", partial)).toThrow(/STORAGE_COSIMG_PUBLIC_BASE_URL/);
  });

  describe("resolveS3ClientConfig（endpoint 形态兼容）", () => {
    const cred = { accessKeyId: "ak", secretAccessKey: "sk", region: "ap-chengdu" };

    it("COS virtual-hosted endpoint（主机名以 bucket. 开头）→ 省略 bucket（path-style 会被平台拒绝）", () => {
      const cfg = resolveS3ClientConfig({
        endpoint: "https://dl-img-01-cn-dev-1251596000.cos.ap-chengdu.myqcloud.com",
        bucket: "dl-img-01-cn-dev-1251596000",
        ...cred,
      });
      expect(cfg.bucket).toBeUndefined();
      expect(cfg.endpoint).toContain("dl-img-01-cn-dev-1251596000");
    });

    it("path-style endpoint（MinIO 等自建网关）→ 保留 bucket", () => {
      const cfg = resolveS3ClientConfig({
        endpoint: "http://127.0.0.1:9000",
        bucket: "my-bucket",
        region: "us-east-1",
        accessKeyId: cred.accessKeyId,
        secretAccessKey: cred.secretAccessKey,
      });
      expect(cfg.bucket).toBe("my-bucket");
    });

    it("显式 addressing 覆盖主机名推断", () => {
      const virtual = resolveS3ClientConfig({
        endpoint: "https://s3.example.com",
        bucket: "my-bucket",
        region: "us-east-1",
        accessKeyId: cred.accessKeyId,
        secretAccessKey: cred.secretAccessKey,
        addressing: "virtual-hosted",
      });
      expect(virtual.bucket).toBeUndefined();
      const path = resolveS3ClientConfig({
        endpoint: "https://my-bucket.s3.example.com",
        bucket: "my-bucket",
        region: "us-east-1",
        accessKeyId: cred.accessKeyId,
        secretAccessKey: cred.secretAccessKey,
        addressing: "path",
      });
      expect(path.bucket).toBe("my-bucket");
    });
  });

  describe("配置对象构造（DB 后端路径）", () => {
    it("createS3Driver(config) 与 env 路径等价", () => {
      Bun.S3Client = FakeS3Client as unknown as typeof Bun.S3Client;
      const driver = createS3Driver({
        name: "db-backend",
        endpoint: ENV.STORAGE_COSIMG_ENDPOINT,
        region: ENV.STORAGE_COSIMG_REGION,
        bucket: ENV.STORAGE_COSIMG_BUCKET,
        accessKeyId: ENV.STORAGE_COSIMG_ACCESS_KEY,
        secretAccessKey: ENV.STORAGE_COSIMG_SECRET_KEY,
        publicBaseUrl: ENV.STORAGE_COSIMG_PUBLIC_BASE_URL,
      });
      expect(driver.name).toBe("db-backend");
      expect(driver.publicUrl("avatars/u1/a.webp")).toBe("https://dl-img-01-cn-dev.api.18bit.cn/avatars/u1/a.webp");
    });

    it("配置对象缺必填项 → fail-fast（只含字段名）", () => {
      expect(() =>
        createS3Driver({
          name: "db-backend",
          endpoint: ENV.STORAGE_COSIMG_ENDPOINT,
          region: ENV.STORAGE_COSIMG_REGION,
          bucket: ENV.STORAGE_COSIMG_BUCKET,
          accessKeyId: ENV.STORAGE_COSIMG_ACCESS_KEY,
          secretAccessKey: "",
          publicBaseUrl: ENV.STORAGE_COSIMG_PUBLIC_BASE_URL,
        }),
      ).toThrow(/STORAGE_MISCONFIGURED.*SECRET_KEY/);
    });
  });
});
