/**
 * 强随机密码生成工具单元测试
 *
 * 用户故事：作为管理员，我希望重置用户密码时由服务端生成强随机一次性密码，
 * 以便密码永不作为 action 入参出现（防日志泄漏，SEC-2）。
 */
import { describe, it, expect } from "bun:test";

import { generateStrongPassword } from "./password";

describe("generateStrongPassword", () => {
  it("默认生成 16 字符密码", () => {
    const password = generateStrongPassword();
    expect(password.length).toBe(16);
  });

  it("包含大写/小写/数字/符号四类字符（密码策略）", () => {
    const password = generateStrongPassword();
    expect(password).toMatch(/[A-Z]/);
    expect(password).toMatch(/[a-z]/);
    expect(password).toMatch(/[0-9]/);
    expect(password).toMatch(/[^A-Za-z0-9]/);
  });

  it("长度下限为 8（即使请求更短）", () => {
    expect(generateStrongPassword(4).length).toBe(8);
  });

  it("长度上限为 128", () => {
    expect(generateStrongPassword(256).length).toBe(128);
  });

  it("每次生成结果不同（随机性）", () => {
    const a = generateStrongPassword();
    const b = generateStrongPassword();
    expect(a).not.toBe(b);
  });

  it("排除易混淆字符 0/O/1/l/I", () => {
    for (let i = 0; i < 50; i += 1) {
      const password = generateStrongPassword();
      expect(password).not.toMatch(/[0O1lI]/);
    }
  });
});
