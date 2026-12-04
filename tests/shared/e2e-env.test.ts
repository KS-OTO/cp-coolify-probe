/**
 * tests/shared/e2e-env 纯逻辑单测（W8 基座自证；bun test，无服务/DB 依赖）。
 */
import { describe, it, expect } from "bun:test";

import { E2E_RUN_ID, E2E_RUN_PREFIX, checkE2EDatabasePolicy, e2eDatabaseUrl, e2eEmail, isE2EHardMode } from "./e2e-env";

describe("A-55 数据库主机白名单", () => {
  const original = process.env.E2E_DATABASE_URL;

  it("localhost / 127.0.0.1 / *e2e* 主机通过", () => {
    for (const host of ["localhost", "127.0.0.1", "e2e-db.internal", "my-e2e-host"]) {
      process.env.E2E_DATABASE_URL = `postgres://u:p@${host}:5432/db`;
      expect(checkE2EDatabasePolicy().ok, host).toBe(true);
    }
  });

  it("远程/生产主机拒绝且原因可读", () => {
    process.env.E2E_DATABASE_URL = "postgres://u:p@db.supabase.co:5432/prod";
    const result = checkE2EDatabasePolicy();
    expect(result.ok).toBe(false);
    expect(result.reason).toContain("db.supabase.co");
    expect(result.reason).toContain("白名单");
  });

  it("无法解析的连接串拒绝（不抛）", () => {
    process.env.E2E_DATABASE_URL = "not-a-url";
    expect(checkE2EDatabasePolicy().ok).toBe(false);
  });

  it("E2E_DATABASE_URL 优先于 DATABASE_URL", () => {
    process.env.E2E_DATABASE_URL = "postgres://localhost:5432/e2e";
    expect(e2eDatabaseUrl()).toContain("localhost:5432/e2e");
  });

  it("NODE_ENV=production 一律拒绝", () => {
    const prev = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    process.env.E2E_DATABASE_URL = "postgres://localhost:5432/e2e";
    expect(checkE2EDatabasePolicy().ok).toBe(false);
    process.env.NODE_ENV = prev;
  });

  it("清理：还原 env", () => {
    if (original === undefined) delete process.env.E2E_DATABASE_URL;
    else process.env.E2E_DATABASE_URL = original;
    expect(e2eDatabaseUrl()).toBeTruthy();
  });
});

describe("A-53 runId 命名空间", () => {
  it("e2eEmail 前缀为 e2e-<runId>-<tag>，域固定 @e2e.test 且全小写", () => {
    const email = e2eEmail("Tag-MixedCase");
    expect(email).toMatch(new RegExp(`^e2e-${E2E_RUN_ID.replace(/-/g, "\\-")}-tag-mixedcase-[a-z0-9]+@e2e\\.test$`));
    expect(email.toLowerCase()).toBe(email);
  });

  it("同 tag 连续调用产生不同地址（序号+时间去重）", () => {
    const a = e2eEmail("dup");
    const b = e2eEmail("dup");
    expect(a).not.toBe(b);
  });

  it("E2E_RUN_PREFIX 与邮箱前缀一致（LIKE 清理键）", () => {
    expect(e2eEmail("x").startsWith(E2E_RUN_PREFIX)).toBe(true);
  });

  it("硬模式开关默认关（本地可收集），E2E_REQUIRE_SERVER=1 才开", () => {
    const prev = process.env.E2E_REQUIRE_SERVER;
    delete process.env.E2E_REQUIRE_SERVER;
    expect(isE2EHardMode()).toBe(false);
    process.env.E2E_REQUIRE_SERVER = "1";
    expect(isE2EHardMode()).toBe(true);
    if (prev === undefined) delete process.env.E2E_REQUIRE_SERVER;
    else process.env.E2E_REQUIRE_SERVER = prev;
  });
});
