/**
 * 用户故事：作为开发者，我需要用户名长度/字符集策略只有一处定义，并同时供给
 * better-auth 服务端 `username()` 插件与前端字段，避免「前端允许、后端拒绝」。
 *
 * 覆盖：常量取值、字符集边界（大小写/下划线/点号允许，连字符/空格/中文拒绝）、
 * 服务端选项构建结果与常量同源。
 */
import { describe, expect, it } from "bun:test";

import {
  buildUsernameServerOptions,
  isValidUsername,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
  USERNAME_PATTERN,
} from "./username-policy";

describe("username 策略 (src/lib/auth/username-policy.ts)", () => {
  it("长度常量为 3–32（上限比官方默认 30 更宽，供国际用户名）", () => {
    expect(USERNAME_MIN_LENGTH).toBe(3);
    expect(USERNAME_MAX_LENGTH).toBe(32);
  });

  it("允许大小写字母/数字/下划线/点号", () => {
    expect(isValidUsername("abc")).toBe(true);
    expect(isValidUsername("Alice_01")).toBe(true);
    expect(isValidUsername("a.b_c9")).toBe(true);
    expect(isValidUsername("x".repeat(USERNAME_MAX_LENGTH))).toBe(true);
  });

  it("拒绝越界长度", () => {
    expect(isValidUsername("ab")).toBe(false);
    expect(isValidUsername("x".repeat(USERNAME_MAX_LENGTH + 1))).toBe(false);
    expect(isValidUsername("")).toBe(false);
  });

  it("拒绝空格、连字符、邮箱符号与非 ASCII 字符", () => {
    expect(isValidUsername("a b")).toBe(false);
    expect(isValidUsername("a-b")).toBe(false);
    expect(isValidUsername("a@b")).toBe(false);
    expect(isValidUsername("用户名")).toBe(false);
  });

  it("字符集常量与判定一致（归一化前校验：保留大小写）", () => {
    expect(USERNAME_PATTERN.test("ABC")).toBe(true);
    expect(USERNAME_PATTERN.test("A B")).toBe(false);
  });

  it("服务端选项与常量同源", () => {
    const options = buildUsernameServerOptions();
    expect(options.minUsernameLength).toBe(USERNAME_MIN_LENGTH);
    expect(options.maxUsernameLength).toBe(USERNAME_MAX_LENGTH);
    expect(options.usernameValidator).toBe(isValidUsername);
  });
});
