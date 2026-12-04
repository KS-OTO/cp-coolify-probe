/**
 * 用户故事：作为系统，我需要为 better-auth `username` 插件提供 `username` /
 * `displayUsername` 两列，以便用户名登录、查重与展示名生效，且与官方插件
 * schema 声明（required:false + unique:true）逐项对齐。
 *
 * 断言方式：`usernameColumns` 只是列构建器（`text()` 的产物），物理形状要在
 * `users` 建表后才能读取——故通过 `getTableConfig(users)` 断言列名/可空/唯一，
 * 并验证两列确实被表展开（避免「定义了列但没进表」的假绿）。
 */
import { describe, expect, it } from "bun:test";

import { getTableConfig } from "drizzle-orm/pg-core";

import { usernameColumns } from "./username";
import { users } from "./users";

const config = getTableConfig(users);

describe("username 插件 schema (src/db/schema/username.ts)", () => {
  it("username 列：物理名 username、唯一、可空（官方 required:false + unique:true）", () => {
    const column = config.columns.find((candidate) => candidate.name === "username");

    expect(column).toBeDefined();
    expect(column?.isUnique).toBe(true);
    expect(column?.notNull).toBe(false);
    // 唯一约束落库名（迁移 0026 由 drizzle-kit 生成）
    expect(column?.uniqueName).toBe("users_username_unique");
  });

  it("displayUsername 列：物理名 display_username、可空、不唯一", () => {
    const column = config.columns.find((candidate) => candidate.name === "display_username");

    expect(column).toBeDefined();
    expect(column?.notNull).toBe(false);
    expect(column?.isUnique).toBe(false);
  });

  it("两列经 users.ts 展开（同一物理表，供 drizzle adapter 的 user 模型写入）", () => {
    expect(Object.keys(usernameColumns)).toEqual(["username", "displayUsername"]);
    expect(users.username.name).toBe("username");
    expect(users.displayUsername.name).toBe("display_username");
  });
});
