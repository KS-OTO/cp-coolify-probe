/**
 * storage 单测（issue #110 / #179）：document scope 驱动组装。
 *
 * s3 路由走 DB 配置注入（不触网，仅验证驱动装配与 publicUrl）；
 * local 走临时目录全链路（put/read/delete/presignGet 分支）。
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { beforeEach, describe, expect, it } from "bun:test";

import type { StorageBackendRuntimeConfig, StorageRoutingConfig } from "@/lib/storage/config";
import { invalidateStorageConfigCache } from "@/lib/storage/registry";

import { createRuleDataStorage } from "./storage";

const SECRET = ["sk", "fixture"].join("");
const UPDATED_AT = "2026-11-27T00:00:00.000Z";

/** DB 路由快照：document → b1 */
const ROUTED: StorageRoutingConfig = {
  masterEnabled: true,
  routes: { document: "b1" },
  backends: [
    {
      id: "b1",
      name: "COS 私有桶",
      provider: "tencent-cos",
      endpoint: "https://bkt-123456.cos.ap-guangzhou.myqcloud.com",
      region: "ap-guangzhou",
      bucket: "bkt-123456",
      publicBaseUrl: "https://cdn.example.com/",
      addressing: "virtual-hosted",
      enabled: true,
      updatedAt: UPDATED_AT,
    },
  ],
};

/** 含密钥的运行时配置 */
const CONNECTION: StorageBackendRuntimeConfig = {
  id: "b1",
  provider: "tencent-cos",
  endpoint: "https://bkt-123456.cos.ap-guangzhou.myqcloud.com",
  region: "ap-guangzhou",
  bucket: "bkt-123456",
  accessKeyId: "ak-fixture",
  secretAccessKey: SECRET,
  publicBaseUrl: "https://cdn.example.com/",
  addressing: "virtual-hosted",
};

beforeEach(() => {
  invalidateStorageConfigCache();
});

describe("createRuleDataStorage", () => {
  it("绑定后端 → s3 驱动（publicBase 去尾斜杠）", async () => {
    const driver = await createRuleDataStorage({
      configLoader: async () => ROUTED,
      connectionLoader: async () => CONNECTION,
    });
    expect(driver.name).toBe("b1");
    expect(driver.publicUrl("docs/u-1/x.jsonl")).toBe("https://cdn.example.com/docs/u-1/x.jsonl");
  });

  it("未绑定 / 总开关关闭 → local 驱动：put/read/delete 全链路", async () => {
    const root = await mkdtemp(join(tmpdir(), "rule-data-storage-"));
    try {
      const driver = await createRuleDataStorage({
        env: { STORAGE_LOCAL_ROOT: root },
        configLoader: async () => ({ ...ROUTED, masterEnabled: false }),
      });
      expect(driver.name).toBe("local");
      expect(driver.publicUrl("docs/u-1/x.jsonl")).toBe("/api/uploads/docs/u-1/x.jsonl");

      await driver.putObject("docs/u-1/x.jsonl", new TextEncoder().encode("hello"), "application/x-ndjson");
      await expect(driver.readObject!("docs/u-1/x.jsonl")).resolves.toEqual(new TextEncoder().encode("hello"));

      await driver.deleteObject("docs/u-1/x.jsonl");
      await expect(driver.readObject!("docs/u-1/x.jsonl")).resolves.toBeNull();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("local 驱动不支持预签名 → presignGet 抛错（presign 分支）", async () => {
    const root = await mkdtemp(join(tmpdir(), "rule-data-storage-"));
    try {
      const driver = await createRuleDataStorage({
        env: { STORAGE_LOCAL_ROOT: root },
        configLoader: async () => ({ ...ROUTED, routes: {} }),
      });
      expect(() => driver.presignGet("docs/u-1/x.jsonl", 60)).toThrow("预签名");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("绑定后端缺失 → fail-fast（STORAGE_MISCONFIGURED）", async () => {
    await expect(
      createRuleDataStorage({
        configLoader: async () => ({ ...ROUTED, backends: [] }),
        connectionLoader: async () => CONNECTION,
      }),
    ).rejects.toThrow("STORAGE_MISCONFIGURED");
  });

  it("解密失败 → fail-fast，不回落 local", async () => {
    await expect(
      createRuleDataStorage({
        configLoader: async () => ROUTED,
        connectionLoader: async () => {
          throw new Error("STORAGE_SECRET_DECRYPT_FAILED");
        },
      }),
    ).rejects.toThrow("STORAGE_SECRET_DECRYPT_FAILED");
  });
});
