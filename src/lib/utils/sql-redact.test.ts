/**
 * SQL 日志敏感参数脱敏单元测试
 *
 * 用户故事：作为安全负责人，我希望 dev 环境 SQL 日志对会话 token、密码哈希、
 * client_secret、key_hash 等敏感列参数打码，以便日志文件可安全分享（SEC-3）。
 */
import { describe, it, expect } from "bun:test";

import { redactSensitiveParams } from "./sql-redact";

describe("redactSensitiveParams", () => {
  it("会话 token 列参数打码", () => {
    const query = 'select * from "sessions" where "sessions"."token" = $1';
    const result = redactSensitiveParams(query, ["7ZAD4u37hsSm3d5qR7kU9TzS866UTqzQ"]);
    expect(result[0]).toBe("[REDACTED]");
  });

  it("密码列参数打码（update 语句）", () => {
    const query = 'update "accounts" set "password" = $1, "updated_at" = $2 where id = $3';
    const result = redactSensitiveParams(query, ["hash-value", "2026-08-10T00:00:00Z", "user-1"]);
    expect(result[0]).toBe("[REDACTED]");
    expect(result[1]).toBe("2026-08-10T00:00:00Z");
    expect(result[2]).toBe("user-1");
  });

  it("client_secret / key_hash 列打码（无引号列名）", () => {
    const query = "select * from oauth_providers where client_secret = $1 and key_hash = $2";
    const result = redactSensitiveParams(query, ["secret-abc", "deadbeef"]);
    expect(result).toEqual(["[REDACTED]", "[REDACTED]"]);
  });

  it("非敏感列参数原样保留", () => {
    const query = 'select * from "users" where "users"."email" = $1 and "users"."role" = $2';
    const result = redactSensitiveParams(query, ["user@example.com", "admin"]);
    expect(result).toEqual(["user@example.com", "admin"]);
  });

  it("多个占位符只打码敏感列对应参数", () => {
    const query = 'update "users" set "banned" = $1, "ban_reason" = $2 where "users"."id" = $3';
    const result = redactSensitiveParams(query, [true, null, "user-1"]);
    expect(result).toEqual([true, null, "user-1"]);
  });

  it("原数组不被修改（不可变性）", () => {
    const query = 'select * from "sessions" where token = $1';
    const params = ["token-value"];
    redactSensitiveParams(query, params);
    expect(params[0]).toBe("token-value");
  });

  it("INSERT 语句密码列按位置打码（注册路径，SEC-3 闭环）", () => {
    const query = 'insert into "users" ("id", "name", "email", "password", "created_at") values ($1, $2, $3, $4, $5)';
    const result = redactSensitiveParams(query, ["u1", "张三", "a@b.com", "hash-abc", "2026-08-10"]);
    expect(result[3]).toBe("[REDACTED]");
    expect(result[0]).toBe("u1");
    expect(result[1]).toBe("张三");
  });

  it("INSERT 语句会话 token 列按位置打码", () => {
    const query = 'insert into "sessions" ("token", "user_id", "expires_at") values ($1, $2, $3)';
    const result = redactSensitiveParams(query, ["session-token-xyz", "u1", "2026-08-17"]);
    expect(result[0]).toBe("[REDACTED]");
    expect(result[1]).toBe("u1");
  });

  it("INSERT 语句非敏感列不打码", () => {
    const query = 'insert into "organizations" ("id", "name", "member_count") values ($1, $2, $3)';
    const result = redactSensitiveParams(query, ["org1", "测试组织", 0]);
    expect(result).toEqual(["org1", "测试组织", 0]);
  });
});
