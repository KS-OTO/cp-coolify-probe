/**
 * 条目规范化测试（C-25）。
 *
 * 每条用例对应「规范化九步」中的一个可观察分支，断言的是返回值而非实现细节。
 */
import { describe, expect, it } from "bun:test";

import { entryDedupeKey, normalizePattern } from "./pattern";

/**
 * 便捷断言：期望失败并给出原因。
 *
 * @param reason - 期望原因码
 * @param input - 规范化输入
 */
function expectFailure(reason: string, input: Parameters<typeof normalizePattern>[0]): void {
  const result = normalizePattern(input);
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.reason).toBe(reason as never);
}

describe("域名规范化", () => {
  it("小写化并保留合法域名", () => {
    expect(normalizePattern({ kind: "blacklist", entryType: "domain", pattern: "Example.COM" })).toEqual({
      ok: true,
      value: "example.com",
    });
  });

  it("去掉前后空白，但拒绝内部空白", () => {
    expect(normalizePattern({ kind: "blacklist", entryType: "domain", pattern: "  a.com  " })).toEqual({
      ok: true,
      value: "a.com",
    });
    expectFailure("internal_whitespace", {
      kind: "blacklist",
      entryType: "domain",
      pattern: "exa mple.com",
    });
  });

  it("去掉一个尾点，两个尾点视为非法", () => {
    expect(normalizePattern({ kind: "blacklist", entryType: "domain", pattern: "a.com." })).toEqual({
      ok: true,
      value: "a.com",
    });
    expectFailure("trailing_dot", { kind: "blacklist", entryType: "domain", pattern: "a.com.." });
  });

  it("国际化域名转 punycode", () => {
    const result = normalizePattern({ kind: "blacklist", entryType: "domain", pattern: "例子.中国" });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toMatch(/^xn--.+/);
  });

  it("拒绝 scheme / 路径 / 端口 / 查询串 / userinfo", () => {
    expectFailure("scheme", { kind: "blacklist", entryType: "domain", pattern: "https://a.com" });
    expectFailure("path_or_port", { kind: "blacklist", entryType: "domain", pattern: "a.com/path" });
    expectFailure("path_or_port", { kind: "blacklist", entryType: "domain", pattern: "a.com:8080" });
    expectFailure("query_or_fragment", { kind: "blacklist", entryType: "domain", pattern: "a.com?x=1" });
    expectFailure("userinfo", { kind: "blacklist", entryType: "domain", pattern: "u@a.com" });
  });

  it("拒绝非法标签", () => {
    expectFailure("label_invalid", { kind: "blacklist", entryType: "domain", pattern: "-a.com" });
    expectFailure("label_invalid", { kind: "blacklist", entryType: "domain", pattern: "a..com" });
    expectFailure("label_invalid", {
      kind: "blacklist",
      entryType: "domain",
      pattern: `${"a".repeat(64)}.com`,
    });
  });

  it("超长 pattern 被拒绝", () => {
    expectFailure("too_long", {
      kind: "blacklist",
      entryType: "domain",
      pattern: `${"a".repeat(600)}.com`,
    });
  });
});

describe("通配规范化", () => {
  it("只允许 *. 前缀，且至少两段", () => {
    expect(normalizePattern({ kind: "blacklist", entryType: "wildcard", pattern: "*.Example.com" })).toEqual({
      ok: true,
      value: "*.example.com",
    });
    expectFailure("wildcard_depth", {
      kind: "blacklist",
      entryType: "wildcard",
      pattern: "*.com",
    });
    expectFailure("wildcard_position", {
      kind: "blacklist",
      entryType: "wildcard",
      pattern: "a.*.com",
    });
    expectFailure("wildcard_position", {
      kind: "blacklist",
      entryType: "wildcard",
      pattern: "a.com*",
    });
  });
});

describe("正则规范化", () => {
  it("黑名单正则原样保留（去首尾空白）", () => {
    expect(normalizePattern({ kind: "blacklist", entryType: "regex", pattern: " ^ads?\\..*\\.com$ " })).toEqual({
      ok: true,
      value: "^ads?\\..*\\.com$",
    });
  });

  it("白名单不允许正则", () => {
    expectFailure("regex_on_whitelist", {
      kind: "whitelist",
      entryType: "regex",
      pattern: ".*",
    });
  });

  it("拒绝 RE2 不支持的构造（回引用/前后瞻）", () => {
    expectFailure("regex_unsupported", {
      kind: "blacklist",
      entryType: "regex",
      pattern: "(a)\\1",
    });
    expectFailure("regex_unsupported", {
      kind: "blacklist",
      entryType: "regex",
      pattern: "(?<=a)b",
    });
  });

  it("无法编译的正则被拒绝", () => {
    expectFailure("regex_invalid", { kind: "blacklist", entryType: "regex", pattern: "([a-z" });
  });

  it("超长正则被拒绝", () => {
    expectFailure("regex_too_long", {
      kind: "blacklist",
      entryType: "regex",
      pattern: "a".repeat(513),
    });
  });
});

describe("去重键", () => {
  it("同类别同类型同值 → 同键；换类别 → 不同键（支撑黑白互斥判定）", () => {
    const black = entryDedupeKey("blacklist", "domain", "a.com");
    expect(entryDedupeKey("blacklist", "domain", "a.com")).toBe(black);
    expect(entryDedupeKey("whitelist", "domain", "a.com")).not.toBe(black);
    expect(entryDedupeKey("blacklist", "wildcard", "a.com")).not.toBe(black);
  });
});
