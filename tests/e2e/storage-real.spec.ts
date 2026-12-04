/**
 * E2E · 真实对象存储往返（腾讯云 COS，Bun S3 驱动）。
 *
 * 链路：真实 S3 兼容 API → 写入私有对象 → 预签名 GET 读取 → 删除 →
 * 再次预签名 GET 必须 404；不 mock SDK。
 *
 * 凭据：`E2E_COS_IMG_ACCESS_KEY` / `E2E_COS_IMG_SECRET_KEY` 等只从环境读取
 * （本地 `.env.local` 已被 gitignore；CI 由 secrets 注入），禁止写入源码。
 *
 * 运行：
 *   bun test tests/e2e/storage-real.spec.ts
 */
import { describe, expect, test } from "bun:test";

import { createS3Driver } from "@/lib/storage/drivers/s3";

import "../shared/e2e-env";

const IMG = {
  endpoint: "https://dl-img-01-cn-dev-1251596000.cos.ap-chengdu.myqcloud.com",
  region: "ap-chengdu",
  bucket: "dl-img-01-cn-dev-1251596000",
  publicBaseUrl: "https://dl-img-01-cn-dev.api.18bit.cn",
  accessKeyId: process.env.E2E_COS_IMG_ACCESS_KEY ?? "",
  secretAccessKey: process.env.E2E_COS_IMG_SECRET_KEY ?? "",
};

const OTHER = {
  endpoint: "https://dl-other-01-cn-dev-1251596000.cos.ap-nanjing.myqcloud.com",
  region: "ap-nanjing",
  bucket: "dl-other-01-cn-dev-1251596000",
  publicBaseUrl: "https://dl-other-01-cn-dev.api.18bit.cn",
  accessKeyId: process.env.E2E_COS_OTHER_ACCESS_KEY ?? "",
  secretAccessKey: process.env.E2E_COS_OTHER_SECRET_KEY ?? "",
};

const OSS_IMG = {
  endpoint: "https://dl-img-01-cn-dev.s3.oss-cn-chengdu.aliyuncs.com",
  region: "cn-chengdu",
  bucket: "dl-img-01-cn-dev",
  // OSS 公开直链只能走原生域名；S3 Endpoint 仅服务签名 API
  publicBaseUrl: "https://dl-img-01-cn-dev.oss-cn-chengdu.aliyuncs.com",
  accessKeyId: process.env.E2E_OSS_IMG_ACCESS_KEY ?? "",
  secretAccessKey: process.env.E2E_OSS_IMG_SECRET_KEY ?? "",
};

const OSS_OTHER = {
  endpoint: "https://dl-other-01-cn-dev.s3.oss-cn-heyuan.aliyuncs.com",
  region: "cn-heyuan",
  bucket: "dl-other-01-cn-dev",
  publicBaseUrl: "https://dl-other-01-cn-dev.oss-cn-heyuan.aliyuncs.com",
  accessKeyId: process.env.E2E_OSS_OTHER_ACCESS_KEY ?? "",
  secretAccessKey: process.env.E2E_OSS_OTHER_SECRET_KEY ?? "",
};

const READY = Boolean(IMG.accessKeyId && IMG.secretAccessKey && OTHER.accessKeyId && OTHER.secretAccessKey);
const OSS_READY = Boolean(
  OSS_IMG.accessKeyId && OSS_IMG.secretAccessKey && OSS_OTHER.accessKeyId && OSS_OTHER.secretAccessKey,
);

if (!READY) {
  console.warn("⏭️ 对象存储 E2E 未就绪：缺少 E2E_COS_IMG_* / E2E_COS_OTHER_*（凭据只从环境注入）");
}

const RUN_ID = (process.env.E2E_RUN_ID ?? crypto.randomUUID()).replaceAll(/[^A-Za-z0-9_-]/g, "").slice(0, 32);

/** 写入 → 签名读取 → 删除 → 签名读取 404。 */
async function roundTrip(name: string, config: typeof IMG, access: "public" | "presign"): Promise<void> {
  const driver = createS3Driver({ name, ...config });
  const key = `e2e/${RUN_ID}/${crypto.randomUUID()}.txt`;
  const body = new TextEncoder().encode(`e2e object ${RUN_ID}`);

  try {
    await driver.putObject(key, body, "text/plain", access);
    const signed = driver.presignGet(key, 300);
    expect(signed.startsWith("https://")).toBe(true);

    const read = await Bun.fetch(signed);
    expect(read.status, `${name} 预签名读取失败`).toBe(200);
    expect(await read.text()).toBe(`e2e object ${RUN_ID}`);

    await driver.deleteObject(key);

    const afterDelete = await Bun.fetch(driver.presignGet(key, 300));
    expect(afterDelete.status, `${name} 删除后仍可读取`).toBe(404);
  } finally {
    // 失败清理：删除幂等，重复删除不抛错
    await driver.deleteObject(key).catch(() => undefined);
  }
}

describe.skipIf(!READY)("对象存储真实往返（腾讯云 COS）", () => {
  test("图片桶：私有写入 → 签名读取 → 删除", async () => {
    await roundTrip("e2e-cos-img", IMG, "presign");
  }, 30_000);

  test("其他桶：私有写入 → 签名读取 → 删除", async () => {
    await roundTrip("e2e-cos-other", OTHER, "presign");
  }, 30_000);

  test("其他桶：私有对象直链不可匿名读取", async () => {
    const driver = createS3Driver({ name: "e2e-cos-private", ...OTHER });
    const key = `e2e/${RUN_ID}/${crypto.randomUUID()}.txt`;
    try {
      await driver.putObject(key, new TextEncoder().encode("private"), "text/plain", "presign");
      const direct = await Bun.fetch(`${OTHER.publicBaseUrl}/${key}`);
      expect(direct.status).toBe(403);
    } finally {
      await driver.deleteObject(key).catch(() => undefined);
    }
  }, 30_000);
});

describe.skipIf(!OSS_READY)("对象存储真实往返（阿里云 OSS）", () => {
  test("图片桶：私有写入 → 签名读取 → 删除", async () => {
    await roundTrip("e2e-oss-img", OSS_IMG, "presign");
  }, 30_000);

  test("图片桶：公开 ACL 写入 → 原生域名匿名读取（头像/Logo 真实路径）", async () => {
    const driver = createS3Driver({ name: "e2e-oss-public", ...OSS_IMG });
    const key = `e2e/${RUN_ID}/${crypto.randomUUID()}.txt`;
    try {
      await driver.putObject(key, new TextEncoder().encode("public"), "text/plain", "public");
      const direct = await Bun.fetch(`${OSS_IMG.publicBaseUrl}/${key}`);
      expect(direct.status, "OSS 公开直链不可读：请关闭桶的「阻止公共访问」并允许对象公共读").toBe(200);
    } finally {
      await driver.deleteObject(key).catch(() => undefined);
    }
  }, 30_000);

  test("其他桶：私有写入 → 签名读取 → 删除", async () => {
    await roundTrip("e2e-oss-other", OSS_OTHER, "presign");
  }, 30_000);

  test("其他桶：私有对象直链不可匿名读取", async () => {
    const driver = createS3Driver({ name: "e2e-oss-private", ...OSS_OTHER });
    const key = `e2e/${RUN_ID}/${crypto.randomUUID()}.txt`;
    try {
      await driver.putObject(key, new TextEncoder().encode("private"), "text/plain", "presign");
      const direct = await Bun.fetch(`${OSS_OTHER.publicBaseUrl}/${key}`);
      expect([403, 404]).toContain(direct.status);
    } finally {
      await driver.deleteObject(key).catch(() => undefined);
    }
  }, 30_000);
});
