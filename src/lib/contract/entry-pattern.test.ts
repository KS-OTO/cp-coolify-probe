/**
 * 条目值规范化单测（P2-02）：域名/通配/正则/adblock 与白名单类型限制。
 *
 * 规格真源：APP `03_防护方案与策略对象.md` §1.5。
 */
import { describe, expect, it } from "bun:test";

import { isValidDomain, normalizePattern } from "./entry-pattern";

describe("normalizePattern（域名）", () => {
  it("剥协议、端口、路径并小写", () => {
    expect(normalizePattern("HTTPS://Example.COM:8443/path?x=1", "blacklist")).toEqual({
      ok: true,
      pattern: "example.com",
      entryType: "domain",
    });
  });

  it("去尾部点", () => {
    expect(normalizePattern("example.com.", "whitelist")).toEqual({
      ok: true,
      pattern: "example.com",
      entryType: "domain",
    });
  });

  it("非法域名 → syntax", () => {
    for (const raw of ["localhost", "a..b", "-bad.com", "bad-.com", "例子.中国"]) {
      expect(normalizePattern(raw, "blacklist"), raw).toEqual({ ok: false, reason: "syntax" });
    }
  });
});

describe("normalizePattern（通配）", () => {
  it("`*` 独占标签即合法", () => {
    expect(normalizePattern("*.example.com", "whitelist")).toEqual({
      ok: true,
      pattern: "*.example.com",
      entryType: "wildcard",
    });
  });

  it("`*` 与字母混在同一标签 → syntax", () => {
    expect(normalizePattern("ads*.example.com", "blacklist")).toEqual({
      ok: false,
      reason: "syntax",
    });
  });
});

describe("normalizePattern（正则 / adblock）", () => {
  it("白名单拒绝正则与 adblock（C-22）", () => {
    expect(normalizePattern("/(ads|track)/", "whitelist")).toEqual({
      ok: false,
      reason: "type_not_allowed",
    });
    expect(normalizePattern("||ads.example.com^", "whitelist")).toEqual({
      ok: false,
      reason: "type_not_allowed",
    });
  });

  it("正则统一包成 `/body/` 并校验可编译", () => {
    expect(normalizePattern("(ads|track)", "blacklist", "regex")).toEqual({
      ok: true,
      pattern: "/(ads|track)/",
      entryType: "regex",
    });
    expect(normalizePattern("(ads|track", "blacklist", "regex")).toEqual({
      ok: false,
      reason: "syntax",
    });
  });

  it("adblock 必须保留 `||` / `^` / `*` 之一并去空白", () => {
    expect(normalizePattern("  ||AdServer.Example.com^  ", "blacklist")).toEqual({
      ok: true,
      pattern: "||adserver.example.com^",
      entryType: "adblock",
    });
    expect(normalizePattern("adserver", "blacklist", "adblock")).toEqual({
      ok: false,
      reason: "syntax",
    });
  });
});

describe("normalizePattern（边界）", () => {
  it("空白 → empty", () => {
    expect(normalizePattern("   ", "blacklist")).toEqual({ ok: false, reason: "empty" });
  });

  it("超过 1024 码点 → too_long", () => {
    expect(normalizePattern("a".repeat(1025), "blacklist")).toEqual({
      ok: false,
      reason: "too_long",
    });
  });

  it("未声明类型时按语法推断", () => {
    expect(normalizePattern("/x/", "blacklist")).toMatchObject({ entryType: "regex" });
    expect(normalizePattern("||x^", "blacklist")).toMatchObject({ entryType: "adblock" });
    expect(normalizePattern("*.x.com", "blacklist")).toMatchObject({ entryType: "wildcard" });
    expect(normalizePattern("x.com", "blacklist")).toMatchObject({ entryType: "domain" });
  });
});

describe("isValidDomain", () => {
  it("要求至少两级标签且每级合法", () => {
    expect(isValidDomain("a.b")).toBe(true);
    expect(isValidDomain("a")).toBe(false);
    expect(isValidDomain("")).toBe(false);
    expect(isValidDomain(`${"a".repeat(64)}.com`)).toBe(false);
  });
});
