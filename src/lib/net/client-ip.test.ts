/**
 * resolveClientIp 契约测试（A-25 验收矩阵：直连 / 单跳 / 多跳 / 伪造左值）。
 *
 * 用户故事：作为限流/审计消费方，我需要唯一口径的客户端 IP 解析——
 * 配了 TRUSTED_PROXIES 时从右向左剥离受信网段；未配置时多段链不可信
 * （左值由攻击者自控），保证「伪造 XFF 换桶」失效（V-RL-1）。
 */
import { describe, expect, it, beforeEach, afterEach } from "bun:test";

import { resolveClientIp } from "./client-ip";

const TRUSTED = ["100.64.0.0/10", "10.0.0.0/8"];

describe("resolveClientIp —— 未配置受信网段（fail-closed 单值口径）", () => {
  const saved = process.env.TRUSTED_PROXIES;
  beforeEach(() => {
    delete process.env.TRUSTED_PROXIES;
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.TRUSTED_PROXIES;
    else process.env.TRUSTED_PROXIES = saved;
  });

  it("直连（无任何转发头）→ null", () => {
    expect(resolveClientIp(new Headers({}))).toBeNull();
  });

  it("单跳单值 XFF → 采信该值", () => {
    expect(resolveClientIp(new Headers({ "x-forwarded-for": "203.0.113.7" }))).toBe("203.0.113.7");
  });

  it("多段链未配置受信网段 → null（左值可伪造，放弃判定）", () => {
    // A-25 核心负例：旧实现取左值 1.2.3.4，新实现必须拒绝
    expect(resolveClientIp(new Headers({ "x-forwarded-for": "1.2.3.4, 5.6.7.8" }))).toBeNull();
  });

  it("x-forwarded-for 缺失时回退 x-real-ip 单值", () => {
    expect(resolveClientIp(new Headers({ "x-real-ip": "9.9.9.9" }))).toBe("9.9.9.9");
  });

  it("x-real-ip 多段同样拒绝", () => {
    expect(resolveClientIp(new Headers({ "x-real-ip": "1.1.1.1, 2.2.2.2" }))).toBeNull();
  });

  it("非法单值（垃圾字符串）→ null", () => {
    expect(resolveClientIp(new Headers({ "x-forwarded-for": "not-an-ip" }))).toBeNull();
  });

  it("headers 为 null/undefined → null", () => {
    expect(resolveClientIp(null)).toBeNull();
    expect(resolveClientIp(undefined)).toBeNull();
  });
});

describe("resolveClientIp —— 受信网段（显式传入）", () => {
  it("多跳：从右向左剥离受信跳，返回首个不可信地址", () => {
    expect(resolveClientIp(new Headers({ "x-forwarded-for": "203.0.113.7, 100.64.0.1" }), TRUSTED)).toBe("203.0.113.7");
  });

  it("伪造左值：攻击者前置假 IP 不改变归属（取最右不可信跳）", () => {
    expect(
      resolveClientIp(new Headers({ "x-forwarded-for": "1.2.3.4, 203.0.113.7, 100.64.0.1, 10.1.2.3" }), TRUSTED),
    ).toBe("203.0.113.7");
  });

  it("整条链都在受信网段内 → null", () => {
    expect(resolveClientIp(new Headers({ "x-forwarded-for": "100.64.5.6, 100.64.0.1" }), TRUSTED)).toBeNull();
  });

  it("链中任一非法跳 → fail-closed null", () => {
    expect(resolveClientIp(new Headers({ "x-forwarded-for": "203.0.113.7, garbage" }), TRUSTED)).toBeNull();
  });

  it("单跳落在受信网段 → null", () => {
    expect(resolveClientIp(new Headers({ "x-forwarded-for": "100.64.0.1" }), TRUSTED)).toBeNull();
  });

  it("畸形 CIDR 条目被忽略，不影响其余匹配", () => {
    expect(
      resolveClientIp(new Headers({ "x-forwarded-for": "203.0.113.7, 100.64.0.1" }), [
        "not-a-cidr/abc",
        "100.64.0.0/10",
      ]),
    ).toBe("203.0.113.7");
  });

  it("env 缺省口径：TRUSTED_PROXIES 逗号列表等价显式参数", () => {
    const saved = process.env.TRUSTED_PROXIES;
    process.env.TRUSTED_PROXIES = "100.64.0.0/10,10.0.0.0/8";
    try {
      expect(resolveClientIp(new Headers({ "x-forwarded-for": "203.0.113.7, 100.64.0.1" }))).toBe("203.0.113.7");
    } finally {
      if (saved === undefined) delete process.env.TRUSTED_PROXIES;
      else process.env.TRUSTED_PROXIES = saved;
    }
  });
});

describe("resolveClientIp —— IPv6 / 规范化", () => {
  it("IPv4-mapped（::ffff:a.b.c.d）还原点分 IPv4", () => {
    expect(resolveClientIp(new Headers({ "x-forwarded-for": "::ffff:203.0.113.7" }), TRUSTED)).toBe("203.0.113.7");
  });

  it("展开式 IPv4-mapped（0:0:0:0:0:ffff:1.2.3.4）同样还原", () => {
    expect(resolveClientIp(new Headers({ "x-forwarded-for": "0:0:0:0:0:ffff:1.2.3.4" }), TRUSTED)).toBe("1.2.3.4");
  });

  it("未指定 IPv6（:: 与全零）→ null", () => {
    expect(resolveClientIp(new Headers({ "x-forwarded-for": "::" }), TRUSTED)).toBeNull();
    expect(
      resolveClientIp(new Headers({ "x-forwarded-for": "0000:0000:0000:0000:0000:0000:0000:0000" }), TRUSTED),
    ).toBeNull();
  });

  it("IPv6 受信跳剥离（::1 配受信网段），输出小写", () => {
    expect(resolveClientIp(new Headers({ "x-forwarded-for": "2001:DB8::1, ::1" }), ["::1"])).toBe("2001:db8::1");
  });

  it("IPv6 CIDR 前缀匹配（/124 边界内外）", () => {
    // ::1 落 2001:db8::/124（尾 4 bit 内）→ 剥离；::ff 越界 → 归属真实客户端
    expect(resolveClientIp(new Headers({ "x-forwarded-for": "2001:db8::ff, 2001:db8::1" }), ["2001:db8::/124"])).toBe(
      "2001:db8::ff",
    );
  });

  it("IPv6 完整 8 组无压缩合法", () => {
    expect(
      resolveClientIp(new Headers({ "x-forwarded-for": "2001:0db8:0000:0000:0000:0000:0000:0001" }), TRUSTED),
    ).toBe("2001:0db8:0000:0000:0000:0000:0000:0001");
  });

  it("压缩 :: 未替代任何组（两侧合计 8）→ 非法 null", () => {
    expect(resolveClientIp(new Headers({ "x-forwarded-for": "1:2:3:4::5:6:7:8" }), TRUSTED)).toBeNull();
  });

  it("IPv6 非法分组（超 4 位 hex / 非 hex）→ null", () => {
    expect(resolveClientIp(new Headers({ "x-forwarded-for": "12345::1" }), TRUSTED)).toBeNull();
    expect(resolveClientIp(new Headers({ "x-forwarded-for": "gggg::1" }), TRUSTED)).toBeNull();
  });
});
