import { readFileSync, readdirSync } from "node:fs";

import { describe, expect, it } from "bun:test";

import { getTableConfig } from "drizzle-orm/pg-core";

import { authEmailEventScenarioValues } from "@/lib/email/domain";

import {
  authEmailEventScenarioAllowedValues,
  authEmailEvents,
  emailDeliveryEvents,
  emailDeliveryLogs,
  emailManagementSources,
  emailProviders,
  emailScenarioKeyValues,
  emailScenarios,
  emailTemplates,
} from "./email";

describe("email database schema", () => {
  it("声明 10 个固定邮件场景", () => {
    expect(emailScenarioKeyValues).toHaveLength(10);
    expect(emailScenarioKeyValues).toContain("email_verification");
    expect(emailScenarioKeyValues).toContain("organization_invitation");
  });

  it("导出邮件投递全部表与安全凭据列", () => {
    for (const table of [
      emailManagementSources,
      emailProviders,
      emailTemplates,
      emailScenarios,
      emailDeliveryEvents,
      emailDeliveryLogs,
    ]) {
      expect(table).toBeDefined();
    }
    expect(Object.keys(emailProviders)).toContain("passwordEncrypted");
    expect(Object.keys(emailDeliveryLogs)).not.toContain("recipient");
    expect(Object.keys(emailDeliveryLogs)).toContain("recipientHash");
  });

  it("单一基线迁移直接建立终态约束与完整种子", () => {
    const migrationUrl = new URL("../../../drizzle/0015_email_delivery_system.sql", import.meta.url);
    const migration = readFileSync(migrationUrl, "utf8");
    const snapshot = readFileSync(new URL("../../../drizzle/meta/0015_snapshot.json", import.meta.url), "utf8");
    expect(migration).toContain(
      'ADD CONSTRAINT "email_scenarios_active_template_scenario_fk" FOREIGN KEY ("active_template_id","scenario_key")',
    );
    expect(migration).toContain(
      'CREATE UNIQUE INDEX "email_delivery_events_source_source_id_unique" ON "email_delivery_events" USING btree ("source","source_id")',
    );
    expect(migration).not.toContain("email_delivery_events_source_id_unique");
    expect(snapshot).toContain('"email_delivery_events_source_source_id_unique"');
    expect(snapshot).not.toContain('"email_delivery_events_source_id_unique"');
    expect(migration).toContain("'password_changed', 'Password changed', true");
    expect(migration).not.toContain('"secure" boolean DEFAULT true');
    expect(migration).toContain('"secure" boolean NOT NULL');
    expect(migration).toContain(
      'CONSTRAINT "email_providers_tls_matches_port" CHECK (("email_providers"."port" = 465 AND "email_providers"."secure") OR ("email_providers"."port" <> 465 AND NOT "email_providers"."secure"))',
    );
    expect(migration).not.toContain("migration-required");
    expect(migration).not.toContain('ALTER TABLE "email_templates" DROP');
    expect(migration).not.toContain('DROP TABLE "email_templates"');
    expect(migration).not.toContain('DELETE FROM "email_templates"');
    expect(migration).not.toContain('TRUNCATE TABLE "email_templates"');
    expect(migration).toContain(
      `DELETE FROM "system_settings" WHERE "key" IN ('email.from_name', 'email.from_address', 'email.footer_text')`,
    );
    expect(migration).not.toMatch(/INSERT INTO "email_providers"[\s\S]*password_encrypted/);
    expect(migration).not.toContain('password_encrypted") VALUES');
  });

  it("0025 迁移：scenario CHECK 扩 email_changed + oauth_roles 收紧（W1 批准，A-82）", () => {
    const dir = new URL("../../../drizzle/", import.meta.url);
    const file = readdirSync(dir)
      .filter((name) => name.startsWith("0025_") && name.endsWith(".sql"))
      .toSorted()[0];
    expect(file, "缺 drizzle/0025_*.sql——运行 bun run db:generate 后手工加固回填前置").toBeTruthy();
    const migration = readFileSync(new URL(`../../../drizzle/${file}`, import.meta.url), "utf8");
    // ①scenario CHECK：旧约束删除后重建，白名单必须含 email_changed（W1 改邮箱通知）
    expect(migration).toContain('DROP CONSTRAINT "auth_email_events_scenario_allowed"');
    expect(migration).toContain('ADD CONSTRAINT "auth_email_events_scenario_allowed"');
    expect(migration).toContain("'email_changed'");
    // ②A-82：先回填存量 NULL 再 SET NOT NULL（顺序敏感）
    expect(migration).toMatch(
      /UPDATE "users" SET "oauth_roles" = '' WHERE "oauth_roles" IS NULL[\s\S]*ALTER TABLE "users" ALTER COLUMN "oauth_roles" SET NOT NULL/,
    );
    expect(migration).toContain(`ALTER TABLE "users" ALTER COLUMN "oauth_roles" SET DEFAULT ''`);
    // ③回滚脚本存在且逆操作齐全
    const rollbackFile = readdirSync(new URL("../../../drizzle/rollback/", import.meta.url))
      .filter((name) => name.startsWith("0025_"))
      .toSorted()[0];
    expect(rollbackFile, "缺 drizzle/rollback/0025_*.rollback.sql").toBeTruthy();
    const rollback = readFileSync(new URL(`../../../drizzle/rollback/${rollbackFile}`, import.meta.url), "utf8");
    expect(rollback).toContain("email_changed");
    expect(rollback).not.toMatch(/ADD CONSTRAINT "auth_email_events_scenario_allowed"[^)]*'email_changed'/);
    expect(rollback).toContain('ALTER TABLE "users" ALTER COLUMN "oauth_roles" DROP NOT NULL');
  });

  it("authEmailEventScenarioAllowedValues：DB CHECK 白名单数组含 email_changed 且为 domain TS 白名单超集（防两态漂移）", () => {
    expect(authEmailEventScenarioAllowedValues).toContain("email_changed");
    for (const scenario of authEmailEventScenarioValues) {
      expect(authEmailEventScenarioAllowedValues, `domain 白名单 ${scenario} 未入 DB CHECK`).toContain(scenario);
    }
  });
});

/** 各表 DDL 配置：getTableConfig 会实例化列外键回调与额外配置回调（索引/检查约束）。 */
const authEventsConfig = getTableConfig(authEmailEvents);
const providersConfig = getTableConfig(emailProviders);
const templatesConfig = getTableConfig(emailTemplates);
const deliveryLogsConfig = getTableConfig(emailDeliveryLogs);
const deliveryEventsConfig = getTableConfig(emailDeliveryEvents);
const managementSourcesConfig = getTableConfig(emailManagementSources);
const scenariosConfig = getTableConfig(emailScenarios);

describe("邮件表 DDL 形状（索引 / 检查约束 / 外键）", () => {
  it("认证事件表建派发与租约索引，行为约束覆盖场景白名单与状态机", () => {
    expect(authEventsConfig.indexes.map((entry) => entry.config.name)).toEqual([
      "auth_email_events_dispatch_idx",
      "auth_email_events_lease_idx",
    ]);
    expect(authEventsConfig.checks.map((entry) => entry.name)).toEqual([
      "auth_email_events_scenario_allowed",
      "auth_email_events_attempts_nonnegative",
      "auth_email_events_state_consistent",
    ]);
  });

  it("提供方表：启用单例为部分唯一索引，source 外键 restrict", () => {
    const singleton = providersConfig.indexes.find(
      (entry) => entry.config.name === "email_providers_enabled_singleton",
    );
    expect(singleton?.config.unique).toBe(true);
    expect(singleton?.config.where).toBeDefined();
    expect(providersConfig.indexes.some((entry) => entry.config.name === "email_providers_source_id_idx")).toBe(true);
    const fk = providersConfig.foreignKeys[0];
    expect(fk.reference().columns.map((column) => column.name)).toEqual(["source_id"]);
    expect(fk.reference().foreignColumns.map((column) => column.name)).toEqual(["id"]);
    expect(fk.reference().foreignTable[Symbol.for("drizzle:Name")]).toBe("email_management_sources");
    expect(fk.onDelete).toBe("restrict");
  });

  it("提供方表：端口白名单与 TLS-端口匹配等 6 条检查约束", () => {
    expect(providersConfig.checks.map((entry) => entry.name)).toEqual([
      "email_providers_name_length",
      "email_providers_host_length",
      "email_providers_port_allowed",
      "email_providers_tls_matches_port",
      "email_providers_username_length",
      "email_providers_from_name_length",
      "email_providers_max_retries_range",
    ]);
  });

  it("模板表：场景内模板名唯一且活动模板跨表一致，主题三语限长", () => {
    expect(templatesConfig.indexes.map((entry) => [entry.config.name, entry.config.unique])).toEqual([
      ["email_templates_scenario_name_unique", true],
      ["email_templates_id_scenario_unique", true],
    ]);
    expect(templatesConfig.checks.map((entry) => entry.name)).toEqual([
      "email_templates_name_length",
      "email_templates_subject_length",
    ]);
  });

  it("投递审计表按创建时间/场景/状态/提供方建 4 个查询索引", () => {
    expect(deliveryLogsConfig.indexes.map((entry) => entry.config.name)).toEqual([
      "email_delivery_logs_created_at_idx",
      "email_delivery_logs_scenario_created_at_idx",
      "email_delivery_logs_status_idx",
      "email_delivery_logs_provider_id_idx",
      "email_delivery_logs_source_source_id_created_idx",
    ]);
    const providerFk = deliveryLogsConfig.foreignKeys[0];
    expect(providerFk.reference().foreignTable[Symbol.for("drizzle:Name")]).toBe("email_providers");
    expect(providerFk.onDelete).toBe("set null");
  });

  it("投递事件表：source+sourceId 组合唯一（同源事件至多投递一次）", () => {
    const unique = deliveryEventsConfig.indexes.find(
      (entry) => entry.config.name === "email_delivery_events_source_source_id_unique",
    );
    expect(unique?.config.unique).toBe(true);
    expect(unique?.config.columns.map((column) => ("name" in column ? column.name : undefined))).toEqual([
      "source",
      "source_id",
    ]);
  });

  it("管理源表：启用单例唯一且启用必须已实现", () => {
    const singleton = managementSourcesConfig.indexes.find(
      (entry) => entry.config.name === "email_management_sources_enabled_singleton",
    );
    expect(singleton?.config.unique).toBe(true);
    expect(singleton?.config.where).toBeDefined();
    expect(managementSourcesConfig.checks.map((entry) => entry.name)).toEqual([
      "email_management_sources_enabled_requires_implemented",
    ]);
  });

  it("场景表：启用索引 + 复合外键（active_template_id, scenario_key → 模板）restrict", () => {
    expect(scenariosConfig.indexes.map((entry) => entry.config.name)).toEqual(["email_scenarios_enabled_idx"]);
    const fk = scenariosConfig.foreignKeys[0];
    expect(fk.reference().columns.map((column) => column.name)).toEqual(["active_template_id", "scenario_key"]);
    expect(fk.reference().foreignColumns.map((column) => column.name)).toEqual(["id", "scenario"]);
    expect(fk.reference().foreignTable[Symbol.for("drizzle:Name")]).toBe("email_templates");
    expect(fk.onDelete).toBe("restrict");
  });
});
