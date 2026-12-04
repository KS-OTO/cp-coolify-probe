/**
 * IP 工具测试
 */
import { describe, it, expect, beforeEach, afterEach } from "bun:test";

import { isValidIpv4, isValidIpv6, normalizeClientIp, resolveClientIp } from "./ip";

describe("normalizeClientIp", () => {
  it("普通 IPv4 原样返回", () => {
    expect(normalizeClientIp("192.168.1.1")).toBe("192.168.1.1");
  });

  it("IPv4-mapped IPv6 去掉前缀", () => {
    expect(normalizeClientIp("::ffff:127.0.0.1")).toBe("127.0.0.1");
  });

  it("x-forwarded-for 链取第一个地址", () => {
    expect(normalizeClientIp("203.0.113.5, 70.41.3.18, 150.172.238.178")).toBe("203.0.113.5");
  });

  it("IPv6 原样返回", () => {
    expect(normalizeClientIp("::1")).toBe("::1");
  });

  it("IPv6 全零地址（未指定）返回 null", () => {
    expect(normalizeClientIp("0000:0000:0000:0000:0000:0000:0000:0000")).toBeNull();
    expect(normalizeClientIp("0:0:0:0:0:0:0:0")).toBeNull();
    expect(normalizeClientIp("::")).toBeNull();
  });

  it("大写 IPv4-mapped IPv6 前缀同样去掉", () => {
    expect(normalizeClientIp("::FFFF:192.168.1.1")).toBe("192.168.1.1");
  });

  it("空值返回 null", () => {
    expect(normalizeClientIp(null)).toBeNull();
    expect(normalizeClientIp(undefined)).toBeNull();
    expect(normalizeClientIp("")).toBeNull();
  });

  it("纯逗号返回 null", () => {
    expect(normalizeClientIp(",,")).toBeNull();
  });

  it("非法值返回 null", () => {
    expect(normalizeClientIp("not-an-ip")).toBeNull();
    expect(normalizeClientIp("999.1.1.1")).toBeNull();
    expect(normalizeClientIp("1.2.3")).toBeNull();
    expect(normalizeClientIp("1.2.3.4.5")).toBeNull();
    expect(normalizeClientIp("12345:6789:abcd::1")).toBeNull();
  });

  it("链中首个地址非法时跳过取下一个合法地址", () => {
    expect(normalizeClientIp("bad-ip, 203.0.113.5")).toBe("203.0.113.5");
    expect(normalizeClientIp("::, 10.0.0.1")).toBe("10.0.0.1");
  });

  it("合法 IPv6（含 loopback）原样保留", () => {
    expect(normalizeClientIp("240e:390:abcd::1")).toBe("240e:390:abcd::1");
    expect(normalizeClientIp("fe80::1")).toBe("fe80::1");
  });
});

describe("isValidIpv4", () => {
  it("合法 IPv4 返回 true", () => {
    expect(isValidIpv4("192.168.1.1")).toBe(true);
    expect(isValidIpv4("0.0.0.0")).toBe(true);
    expect(isValidIpv4("255.255.255.255")).toBe(true);
  });

  it("非法 IPv4 返回 false", () => {
    expect(isValidIpv4("256.1.1.1")).toBe(false);
    expect(isValidIpv4("1.2.3")).toBe(false);
    expect(isValidIpv4("abc.1.1.1")).toBe(false);
  });
});

describe("isValidIpv6", () => {
  it("合法 IPv6 返回 true", () => {
    expect(isValidIpv6("::1")).toBe(true);
    expect(isValidIpv6("2001:db8::1")).toBe(true);
    expect(isValidIpv6("240e:390:abcd:ef01::1")).toBe(true);
    expect(isValidIpv6("::ffff:192.168.1.1")).toBe(true);
  });

  it("非法 IPv6 返回 false", () => {
    expect(isValidIpv6("1.2.3.4")).toBe(false);
    expect(isValidIpv6("12345::1")).toBe(false);
    expect(isValidIpv6("gggg::1")).toBe(false);
    expect(isValidIpv6("a:b:c:d:e:f:g:h:i")).toBe(false);
  });
});

describe("resolveClientIp（委托 @/lib/net/client-ip 唯一实现，A-25 fail-closed 口径）", () => {
  const saved = process.env.TRUSTED_PROXIES;
  beforeEach(() => {
    delete process.env.TRUSTED_PROXIES;
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.TRUSTED_PROXIES;
    else process.env.TRUSTED_PROXIES = saved;
  });

  it("单值 x-forwarded-for 直取", () => {
    expect(resolveClientIp({ get: (n: string) => (n === "x-forwarded-for" ? "203.0.113.5" : null) })).toBe(
      "203.0.113.5",
    );
  });

  it("多段链未配置受信网段 → null（不再取左值，防伪造换桶）", () => {
    expect(resolveClientIp({ get: () => "203.0.113.5, 10.0.0.1" })).toBeNull();
  });

  it("x-forwarded-for 缺失时回退 x-real-ip", () => {
    const headers = {
      get: (name: string) => (name === "x-real-ip" ? "10.0.0.8" : null),
    };
    expect(resolveClientIp(headers)).toBe("10.0.0.8");
  });

  it("x-forwarded-for 非法时回退 x-real-ip", () => {
    const headers = {
      get: (name: string) => (name === "x-forwarded-for" ? "bad-ip" : "::1"),
    };
    expect(resolveClientIp(headers)).toBe("::1");
  });

  it("两个头都无合法地址时返回 null", () => {
    expect(resolveClientIp({ get: () => null })).toBeNull();
    expect(resolveClientIp(null)).toBeNull();
  });
});
