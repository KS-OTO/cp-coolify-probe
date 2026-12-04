/**
 * 预签名 POST 直传（P3-07）：表单策略与签名。
 *
 * 验收断言：策略含 `content-length-range` 且上界 = `maxBytes`；
 * virtual-hosted 与 path-style 两种 endpoint 形态共用同一套契约测试。
 */
import { describe, expect, it } from "bun:test";

import { buildPresignedPost, postSigningDate, resolvePostUrl } from "./presign-post";

const NOW = new Date("2026-11-21T05:00:00.000Z");

const BASE = {
  bucket: "dl-img-01",
  region: "ap-chengdu",
  accessKeyId: ["ak", "fixture"].join("-"),
  secretAccessKey: ["sk", "fixture"].join("-"),
  key: ["diagnostics", "u-1", "bundle.tar.gz"].join("/"),
  maxBytes: 2 * 1024 * 1024,
  expiresInSeconds: 900,
  now: NOW,
} as const;

/** 解码表单里的 policy（base64 → JSON） */
function decodePolicy(form: { fields: Record<string, string> }): {
  expiration: string;
  conditions: unknown[];
} {
  return JSON.parse(Buffer.from(form.fields.policy, "base64").toString("utf8")) as {
    expiration: string;
    conditions: unknown[];
  };
}

describe("预签名 POST 表单（endpoint 两形态）", () => {
  const shapes = [
    { name: "virtual-hosted", endpoint: "https://dl-img-01.cos.ap-chengdu.myqcloud.com" },
    { name: "path-style", endpoint: "https://cos.ap-chengdu.myqcloud.com" },
  ] as const;

  for (const shape of shapes) {
    it(`${shape.name}：策略含 content-length-range 且上界 = maxBytes`, () => {
      const form = buildPresignedPost({ ...BASE, endpoint: shape.endpoint });
      const policy = decodePolicy(form);

      expect(policy.conditions).toContainEqual(["content-length-range", 1, BASE.maxBytes]);
      expect(policy.conditions).toContainEqual(["eq", "$key", BASE.key]);
      expect(policy.conditions).toContainEqual({ bucket: BASE.bucket });
      expect(policy.expiration).toBe("2026-11-21T05:15:00.000Z");

      expect(form.fields["x-amz-algorithm"]).toBe("AWS4-HMAC-SHA256");
      expect(form.fields["x-amz-credential"]).toBe(`ak-fixture/20261121/ap-chengdu/s3/aws4_request`);
      expect(form.fields["x-amz-date"]).toBe("20261121T050000Z");
      expect(form.fields["x-amz-signature"]).toMatch(/^[0-9a-f]{64}$/);
      expect(form.fields.key).toBe(BASE.key);
      expect(form.expiresAt).toBe("2026-11-21T05:15:00.000Z");
    });
  }

  it("提交地址随 endpoint 形态变化（virtual-hosted 不重复拼桶名）", () => {
    expect(resolvePostUrl("https://dl-img-01.cos.ap-chengdu.myqcloud.com/", "dl-img-01")).toBe(
      "https://dl-img-01.cos.ap-chengdu.myqcloud.com",
    );
    expect(resolvePostUrl("https://cos.ap-chengdu.myqcloud.com/", "dl-img-01")).toBe(
      "https://cos.ap-chengdu.myqcloud.com/dl-img-01",
    );
  });

  it("固定时钟下签名稳定，改上界即换策略与签名", () => {
    const a = buildPresignedPost({ ...BASE, endpoint: shapes[1].endpoint });
    const b = buildPresignedPost({ ...BASE, endpoint: shapes[1].endpoint });
    const c = buildPresignedPost({
      ...BASE,
      endpoint: shapes[1].endpoint,
      maxBytes: BASE.maxBytes + 1,
    });

    expect(b.fields.policy).toBe(a.fields.policy);
    expect(b.fields["x-amz-signature"]).toBe(a.fields["x-amz-signature"]);
    expect(c.fields.policy).not.toBe(a.fields.policy);
    expect(c.fields["x-amz-signature"]).not.toBe(a.fields["x-amz-signature"]);
  });

  it("时间戳格式（YYYYMMDDTHHMMSSZ / YYYYMMDD）", () => {
    expect(postSigningDate(NOW)).toEqual({
      amzDate: "20261121T050000Z",
      dateStamp: "20261121",
    });
  });

  it("越界参数与非法键拒绝", () => {
    const endpoint = shapes[1].endpoint;
    expect(() => buildPresignedPost({ ...BASE, endpoint, maxBytes: 0 })).toThrow(/maxBytes/);
    expect(() => buildPresignedPost({ ...BASE, endpoint, maxBytes: 1.5 })).toThrow(/maxBytes/);
    expect(() => buildPresignedPost({ ...BASE, endpoint, expiresInSeconds: 0 })).toThrow(/expiresInSeconds/);
    expect(() => buildPresignedPost({ ...BASE, endpoint, expiresInSeconds: 604801 })).toThrow(/expiresInSeconds/);
    expect(() => buildPresignedPost({ ...BASE, endpoint, key: "../etc/passwd" })).toThrow();
  });
});
