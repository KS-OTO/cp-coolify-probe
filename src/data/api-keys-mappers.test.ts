/**
 * API Key DTO 映射（api-keys-mappers）：keyHash / 明文永不泄漏，metadata 归一，
 * 插件行状态与创建来源映射。
 */
import { describe, expect, it } from "bun:test";

import { pluginToDTO, readApiKeyCreatedBy, toDTO } from "./api-keys-mappers";

const created = new Date("2026-02-01T00:00:00.000Z");
const updated = new Date("2026-02-02T00:00:00.000Z");

/** legacy api_keys 行夹具（含 keyHash，DTO 不得泄漏） */
const legacyRow = {
  id: "l1",
  userId: "u1",
  name: "Legacy",
  prefix: "otb_live",
  keyHash: "deadbeef",
  status: "active" as const,
  createdVia: "manual" as const,
  lastUsedAt: null,
  expiresAt: null,
  createdAt: created,
  revokedAt: null,
};

/** 插件 apikey 行夹具（含 key 哈希，DTO 不得泄漏） */
const pluginRow = {
  id: "p1",
  configId: "default",
  name: "CI Key",
  start: "opb_ab12",
  referenceId: "u1",
  prefix: null,
  key: "hashed-key",
  enabled: true,
  lastRequest: null,
  expiresAt: null,
  createdAt: created,
  updatedAt: updated,
  metadata: null as unknown,
};

describe("toDTO（legacy 行）", () => {
  it("映射字段且不泄漏 keyHash/userId", () => {
    const dto = toDTO(legacyRow);
    expect(dto).toMatchObject({
      id: "l1",
      name: "Legacy",
      prefix: "otb_live",
      status: "active",
      createdVia: "manual",
      createdAt: created,
    });
    expect(dto).not.toHaveProperty("keyHash");
    expect(dto).not.toHaveProperty("userId");
  });
});

describe("pluginToDTO（插件行）", () => {
  it("enabled=true → active；revokedAt 为空", () => {
    expect(pluginToDTO(pluginRow)).toMatchObject({ status: "active", revokedAt: null });
  });

  it("enabled=false → revoked；revokedAt 取 updatedAt", () => {
    expect(pluginToDTO({ ...pluginRow, enabled: false })).toMatchObject({
      status: "revoked",
      revokedAt: updated,
    });
  });

  it("name 依次回退 start → prefix → id", () => {
    expect(pluginToDTO({ ...pluginRow, name: null }).name).toBe("opb_ab12");
    expect(pluginToDTO({ ...pluginRow, name: null, start: null, prefix: "pf" }).name).toBe("pf");
    expect(pluginToDTO({ ...pluginRow, name: null, start: null, prefix: null }).name).toBe("p1");
  });

  it("metadata 为 JSON 字符串且 createdVia=api → api；非法 JSON 回落 manual", () => {
    expect(pluginToDTO({ ...pluginRow, metadata: JSON.stringify({ createdVia: "api" }) }).createdVia).toBe("api");
    expect(pluginToDTO({ ...pluginRow, metadata: "{bad" }).createdVia).toBe("manual");
  });

  it("DTO 不含 key 哈希", () => {
    expect(pluginToDTO(pluginRow)).not.toHaveProperty("key");
  });
});

describe("readApiKeyCreatedBy", () => {
  it("JSON 字符串与对象两种形态均可读取", () => {
    expect(readApiKeyCreatedBy(JSON.stringify({ createdBy: "u9" }))).toBe("u9");
    expect(readApiKeyCreatedBy({ createdBy: "u9" })).toBe("u9");
  });

  it("缺失/非字符串/空串 → null", () => {
    expect(readApiKeyCreatedBy(null)).toBeNull();
    expect(readApiKeyCreatedBy("{}")).toBeNull();
    expect(readApiKeyCreatedBy({ createdBy: 42 })).toBeNull();
    expect(readApiKeyCreatedBy({ createdBy: "" })).toBeNull();
  });
});
