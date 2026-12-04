/**
 * 服务端预签名 POST 直传（架构 §3.15：浏览器/端侧表单直传对象存储）。
 *
 * @remarks
 * `Bun.S3Client.presign` 只产 URL 签名（无 `content-length-range`），
 * 无法限制上传体积；POST 直传必须自带**表单策略**（base64 policy + SigV4 签名），
 * 因此此处按 S3 POST Object 规范自行签名，兼容 MinIO / 阿里 OSS(S3 模式) / COS(S3 模式)。
 *
 * 零网络：纯计算，可直接单测。
 */
import { createHmac } from "node:crypto";

import { assertSafeObjectKey } from "./keys";

/** 单文件上限硬顶（5 GiB，S3 multipart 之外的单次 POST 上限） */
const MAX_POST_BYTES = 5 * 1024 * 1024 * 1024;

/** 策略有效期上限（S3 允许 7 天） */
const MAX_EXPIRES_SECONDS = 7 * 24 * 3600;

/** 调用方声明：要上传什么、允许多大、多久内有效 */
export interface PresignPostOptions {
  /** 对象键（已通过 `assertSafeObjectKey`） */
  key: string;
  /** 表单策略允许的字节上限（`content-length-range` 上界） */
  maxBytes: number;
  /** 策略有效期（秒） */
  expiresInSeconds: number;
}

/** 直传表单：URL + 必须原样提交的隐藏字段 */
export interface PresignedPost {
  /** 提交地址（virtual-hosted 或 path-style，取决于 endpoint 形态） */
  url: string;
  /** 必须出现在表单里的字段（`file` 字段需排在其后） */
  fields: Record<string, string>;
  /** 策略过期时刻（ISO 8601） */
  expiresAt: string;
}

/** 签名输入（含凭据；调用方不应记录 secretAccessKey） */
export interface PostSigningInput extends PresignPostOptions {
  /** 存储 endpoint（含协议） */
  endpoint: string;
  /** 存储桶名 */
  bucket: string;
  /** 区域（S3 兼容平台的 SigV4 scope 需要） */
  region: string;
  /** 访问键 */
  accessKeyId: string;
  /** 密钥 */
  secretAccessKey: string;
  /** 当前时刻（测试可注入） */
  now?: Date;
}

/**
 * 生成 SigV4 的时间戳对（`YYYYMMDDTHHMMSSZ` + `YYYYMMDD`）。
 *
 * @param now - 当前时刻
 * @returns 报告用 amzDate 与 dateStamp
 */
export function postSigningDate(now: Date): { amzDate: string; dateStamp: string } {
  const amzDate = now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
  return { amzDate, dateStamp: amzDate.slice(0, 8) };
}

/**
 * 计算 SigV4 派生签名密钥（`AWS4` + secret → date → region → s3 → aws4_request`）。
 *
 * @param secretAccessKey - 密钥
 * @param dateStamp - `YYYYMMDD`
 * @param region - 区域
 * @returns 签名密钥字节
 */
function signingKey(secretAccessKey: string, dateStamp: string, region: string): Buffer {
  const kDate = hmacBytes(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacBytes(kDate, region);
  const kService = hmacBytes(kRegion, "s3");
  return hmacBytes(kService, "aws4_request");
}

/**
 * 对任意字节做 HMAC-SHA256。
 *
 * @param key - 密钥字节或字符串
 * @param message - 消息
 * @returns 摘要字节
 */
function hmacBytes(key: Buffer | string, message: string): Buffer {
  return createHmac("sha256", key).update(message, "utf8").digest();
}

/**
 * 解析 POST 提交地址：virtual-hosted（`<bucket>.<host>`）或 path-style。
 *
 * @param endpoint - 存储 endpoint
 * @param bucket - 桶名
 * @returns 表单 action URL
 */
export function resolvePostUrl(endpoint: string, bucket: string): string {
  const trimmed = endpoint.replace(/\/+$/, "");
  const parsed = new URL(trimmed);
  return parsed.hostname.startsWith(`${bucket}.`) ? trimmed : `${trimmed}/${bucket}`;
}

/**
 * 生成预签名 POST 表单（策略含 `content-length-range`，上界 = `maxBytes`）。
 *
 * @param input - 签名输入
 * @returns 表单 URL、字段与过期时刻
 * @throws Error 键非法 / 上限或有效期越界 / endpoint 畸形
 */
export function buildPresignedPost(input: PostSigningInput): PresignedPost {
  assertSafeObjectKey(input.key);
  if (!Number.isInteger(input.maxBytes) || input.maxBytes < 1 || input.maxBytes > MAX_POST_BYTES) {
    throw new Error(`maxBytes 越界：需为 1~${MAX_POST_BYTES} 的整数`);
  }
  if (
    !Number.isInteger(input.expiresInSeconds) ||
    input.expiresInSeconds < 1 ||
    input.expiresInSeconds > MAX_EXPIRES_SECONDS
  ) {
    throw new Error(`expiresInSeconds 越界：需为 1~${MAX_EXPIRES_SECONDS} 的整数`);
  }

  const now = input.now ?? new Date();
  const { amzDate, dateStamp } = postSigningDate(now);
  const expiresAt = new Date(now.getTime() + input.expiresInSeconds * 1000).toISOString();
  const credential = `${input.accessKeyId}/${dateStamp}/${input.region}/s3/aws4_request`;

  const policy = {
    expiration: expiresAt,
    conditions: [
      { bucket: input.bucket },
      { "x-amz-algorithm": "AWS4-HMAC-SHA256" },
      { "x-amz-credential": credential },
      { "x-amz-date": amzDate },
      ["eq", "$key", input.key],
      ["content-length-range", 1, input.maxBytes],
    ],
  };
  const encodedPolicy = Buffer.from(JSON.stringify(policy), "utf8").toString("base64");
  const signature = hmacBytes(
    signingKey(input.secretAccessKey, dateStamp, input.region),
    encodedPolicy,
  ).toString("hex");

  return {
    url: resolvePostUrl(input.endpoint, input.bucket),
    fields: {
      key: input.key,
      policy: encodedPolicy,
      "x-amz-algorithm": "AWS4-HMAC-SHA256",
      "x-amz-credential": credential,
      "x-amz-date": amzDate,
      "x-amz-signature": signature,
    },
    expiresAt,
  };
}
