/**
 * 短信供应商表 schema 测试。
 *
 * 断言：表/物理列集合、生效唯一索引（部分索引）、场景白名单 CHECK、
 * 排序索引与字段非空/默认值——列变更必须与迁移成对演进。
 */
import { describe, expect, it } from "bun:test";

import { getTableConfig } from "drizzle-orm/pg-core";

import {
  smsAuthTypeValues,
  smsMethodValues,
  smsProviderCodeValues,
  smsProviders,
  smsScenarioValues,
} from "./sms-providers";

describe("sms_providers 表 schema", () => {
  const config = getTableConfig(smsProviders);

  it("表名与物理列集合固定", () => {
    expect(config.name).toBe("sms_providers");
    expect(config.columns.map((column) => column.name).toSorted()).toEqual(
      [
        "id",
        "code",
        "name",
        "enabled",
        "endpoint",
        "method",
        "auth_type",
        "access_key_id",
        "secret_encrypted",
        "sign_name",
        "template_code",
        "scenario",
        "priority",
        "created_at",
        "updated_at",
      ].toSorted(),
    );
  });

  it("主键为 id，必填列非空且默认值符合预期", () => {
    expect(smsProviders.id.primary).toBe(true);
    for (const column of [
      smsProviders.name,
      smsProviders.accessKeyId,
      smsProviders.secretEncrypted,
      smsProviders.signName,
      smsProviders.templateCode,
    ]) {
      expect(column.notNull).toBe(true);
    }
    expect(smsProviders.enabled.default).toBe(false);
    expect(smsProviders.code.default).toBe("aliyun");
    expect(smsProviders.method.default).toBe("POST");
    expect(smsProviders.authType.default).toBe("access_key");
    expect(smsProviders.endpoint.default).toBe("dysmsapi.aliyuncs.com");
    expect(smsProviders.scenario.default).toBe("verify");
    expect(smsProviders.priority.default).toBe(100);
  });

  it("生效通道唯一：enabled 部分唯一索引", () => {
    const uniqueIndexes = config.indexes.filter((index) => index.config.unique);
    const enabledIndex = uniqueIndexes.find((index) => index.config.name === "sms_providers_enabled_singleton");
    expect(enabledIndex).toBeDefined();
    expect(enabledIndex?.config.where).toBeDefined();
  });

  it("priority 建索引（列表排序）", () => {
    expect(config.indexes.some((index) => index.config.name === "sms_providers_priority_idx")).toBe(true);
  });

  it("场景白名单 CHECK 与 TS 常量同源", () => {
    const checks = config.checks.map((check) => check.name);
    expect(checks).toContain("sms_providers_scenario_allowed");
    expect([...smsScenarioValues]).toEqual(["login", "verify", "change-phone", "reset"]);
    expect([...smsProviderCodeValues]).toEqual(["aliyun"]);
    expect([...smsAuthTypeValues]).toEqual(["access_key"]);
    expect([...smsMethodValues]).toEqual(["POST", "GET"]);
  });

  it("长度/范围 CHECK 齐备（防脏数据入库）", () => {
    const checks = config.checks.map((check) => check.name);
    expect(checks).toEqual(
      expect.arrayContaining([
        "sms_providers_name_length",
        "sms_providers_endpoint_length",
        "sms_providers_sign_name_length",
        "sms_providers_template_code_length",
        "sms_providers_access_key_id_length",
        "sms_providers_secret_ciphertext_length",
        "sms_providers_priority_range",
      ]),
    );
  });
});
