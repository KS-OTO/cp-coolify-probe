import { getOpenAPIMeta } from "@orpc/openapi";

import { describe, it, expect } from "bun:test";

import {
  healthOutputSchema,
  systemContract,
  systemStatusOutputSchema,
  updateSystemSettingsInputSchema,
  versionOutputSchema,
} from "./system";

describe("systemContract 结构", () => {
  it("包含 health/status/version/settings 子契约", () => {
    expect(systemContract.health).toBeDefined();
    expect(systemContract.status).toBeDefined();
    expect(systemContract.version).toBeDefined();
    expect(systemContract.settings.get).toBeDefined();
    expect(systemContract.settings.update).toBeDefined();
  });

  it("health 路由为 GET /health（公开）", () => {
    expect(getOpenAPIMeta(systemContract.health)?.method).toBe("GET");
    expect(getOpenAPIMeta(systemContract.health)?.path).toBe("/health");
  });

  it("version 路由为 GET /system/version（后台版本查询）", () => {
    expect(getOpenAPIMeta(systemContract.version)?.method).toBe("GET");
    expect(getOpenAPIMeta(systemContract.version)?.path).toBe("/system/version");
  });

  it("settings.update 路由为 PATCH /system/settings", () => {
    expect(getOpenAPIMeta(systemContract.settings.update)?.method).toBe("PATCH");
    expect(getOpenAPIMeta(systemContract.settings.update)?.path).toBe("/system/settings");
  });
});

describe("healthOutputSchema（健康检查响应）", () => {
  it("接受合法响应（status 固定 ok）", () => {
    expect(healthOutputSchema.parse({ status: "ok", version: "0.1.0", uptime: 12, db: "ok" })).toEqual({
      status: "ok",
      version: "0.1.0",
      uptime: 12,
      db: "ok",
    });
  });

  it("status 非 ok 拒绝", () => {
    expect(healthOutputSchema.safeParse({ status: "degraded", version: "0.1.0", uptime: 1, db: "ok" }).success).toBe(
      false,
    );
  });

  it("db 枚举外拒绝", () => {
    expect(healthOutputSchema.safeParse({ status: "ok", version: "0.1.0", uptime: 1, db: "unknown" }).success).toBe(
      false,
    );
  });

  it("uptime 为负拒绝", () => {
    expect(healthOutputSchema.safeParse({ status: "ok", version: "0.1.0", uptime: -1, db: "ok" }).success).toBe(false);
  });
});

describe("systemStatusOutputSchema（运行状态详情）", () => {
  it("接受合法响应（status 三态 + database 详情）", () => {
    expect(
      systemStatusOutputSchema.parse({
        status: "ok",
        version: "0.1.0",
        uptime: 12,
        database: { status: "ok", latencyMs: 3 },
      }).database,
    ).toEqual({ status: "ok", latencyMs: 3 });
  });

  it("status 枚举外拒绝", () => {
    expect(
      systemStatusOutputSchema.safeParse({
        status: "unknown",
        version: "0.1.0",
        uptime: 1,
        database: { status: "ok", latencyMs: 1 },
      }).success,
    ).toBe(false);
  });
});

describe("versionOutputSchema（版本与构建信息）", () => {
  it("接受合法响应（含 null 构建元数据）", () => {
    expect(
      versionOutputSchema.parse({
        version: "0.1.1",
        commitSha: null,
        buildTime: null,
        environment: "production",
        uptime: 12,
      }),
    ).toEqual({
      version: "0.1.1",
      commitSha: null,
      buildTime: null,
      environment: "production",
      uptime: 12,
    });
  });

  it("接受已注入的构建元数据", () => {
    const parsed = versionOutputSchema.parse({
      version: "0.2.0",
      commitSha: "abc1234deadbe",
      buildTime: "2026-09-14T00:00:00.000Z",
      environment: "production",
      uptime: 0,
    });
    expect(parsed.commitSha).toBe("abc1234deadbe");
  });

  it("缺少 version / 负 uptime / 非字符串 sha 拒绝", () => {
    expect(
      versionOutputSchema.safeParse({ commitSha: null, buildTime: null, environment: "test", uptime: 1 }).success,
    ).toBe(false);
    expect(
      versionOutputSchema.safeParse({
        version: "0.1.1",
        commitSha: null,
        buildTime: null,
        environment: "test",
        uptime: -1,
      }).success,
    ).toBe(false);
    expect(
      versionOutputSchema.safeParse({
        version: "0.1.1",
        commitSha: 42,
        buildTime: null,
        environment: "test",
        uptime: 1,
      }).success,
    ).toBe(false);
  });
});

describe("updateSystemSettingsInputSchema（修改系统参数）", () => {
  it("接受字符串键值表", () => {
    expect(
      updateSystemSettingsInputSchema.parse({ settings: { siteName: "OTB", "maintenance.mode": "false" } }).settings,
    ).toEqual({ siteName: "OTB", "maintenance.mode": "false" });
  });

  it("值非字符串拒绝", () => {
    expect(updateSystemSettingsInputSchema.safeParse({ settings: { siteName: 123 } }).success).toBe(false);
  });

  it("空 settings 对象可接受；缺少 settings 键拒绝", () => {
    expect(updateSystemSettingsInputSchema.safeParse({ settings: {} }).success).toBe(true);
    expect(updateSystemSettingsInputSchema.safeParse({}).success).toBe(false);
  });
});
