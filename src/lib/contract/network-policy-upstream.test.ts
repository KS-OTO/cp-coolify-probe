/**
 * 上游字段校验单测（P2-04，APP API-49）。
 *
 * 覆盖 `system` 占位语义、`encrypted` 协议安全、条数上下限与回落上游。
 */
import { describe, expect, it } from "bun:test";

import { validateUpstreams } from "./network-policy-upstream";

describe("validateUpstreams（P2-04）", () => {
  it("`system` 下上游原样保存且不报错（即使协议不安全）", () => {
    const result = validateUpstreams(
      { upstreams: ["ftp://dns.example", "1.1.1.1"], bootstrapDns: ["not-an-ip"] },
      "system",
    );
    expect(result.problems).toEqual([]);
    expect(result.upstreams.map((item) => item.url)).toEqual(["ftp://dns.example", "1.1.1.1"]);
    expect(result.bootstrapDns).toEqual(["not-an-ip"]);
  });

  it("`encrypted` 下 https 推导为 doh、tls 推导为 dot", () => {
    const result = validateUpstreams(
      { upstreams: ["https://dns.example/dns-query", "tls://dns.example"] },
      "encrypted",
    );
    expect(result.problems).toEqual([]);
    expect(result.upstreams).toEqual([
      { url: "https://dns.example/dns-query", protocol: "doh", source: "custom" },
      { url: "tls://dns.example", protocol: "dot", source: "custom" },
    ]);
  });

  it("对象条目保留 `source=preset`", () => {
    const result = validateUpstreams(
      { upstreams: [{ url: "https://dns.example/dns-query", source: "preset" }] },
      "encrypted",
    );
    expect(result.problems).toEqual([]);
    expect(result.upstreams[0]).toEqual({
      url: "https://dns.example/dns-query",
      protocol: "doh",
      source: "preset",
    });
  });

  it("协议不安全 → EC-66 unsafe_scheme", () => {
    const result = validateUpstreams({ upstreams: ["ftp://dns.example"] }, "encrypted");
    expect(result.problems).toContainEqual({
      code: "EC-66",
      field: "upstreams",
      reason: "unsafe_scheme",
    });
  });

  it("URL 含 userinfo → EC-66 url_has_userinfo", () => {
    const result = validateUpstreams({ upstreams: ["https://user:secret@dns.example/dns-query"] }, "encrypted");
    expect(result.problems.map((item) => item.reason)).toContain("url_has_userinfo");
  });

  it("明文 53 端口 → EC-66 plaintext_53", () => {
    const result = validateUpstreams({ upstreams: ["https://dns.example:53/dns-query"] }, "encrypted");
    expect(result.problems.map((item) => item.reason)).toContain("plaintext_53");
  });

  it("声明协议与 scheme 不符 → EC-64 protocol_mismatch", () => {
    const result = validateUpstreams(
      { upstreams: [{ url: "https://dns.example/dns-query", protocol: "dot" }] },
      "encrypted",
    );
    expect(result.problems).toContainEqual({
      code: "EC-64",
      field: "upstreams",
      reason: "protocol_mismatch",
    });
  });

  it("`encrypted` 下 0 条上游 → EC-64 count_out_of_range", () => {
    const result = validateUpstreams({}, "encrypted");
    expect(result.problems).toContainEqual({
      code: "EC-64",
      field: "upstreams",
      reason: "count_out_of_range",
    });
  });

  it("`encrypted` 下超过 10 条 → EC-64 count_out_of_range", () => {
    const upstreams = Array.from({ length: 11 }, (_, index) => `https://dns${index}.example/dns`);
    const result = validateUpstreams({ upstreams }, "encrypted");
    expect(result.problems).toContainEqual({
      code: "EC-64",
      field: "upstreams",
      reason: "count_out_of_range",
    });
  });

  it("`upstreamMode` 非法 → EC-64 enum_invalid 并回落 load_balance", () => {
    const result = validateUpstreams(
      { upstreams: ["https://dns.example/dns-query"], upstreamMode: "random" },
      "encrypted",
    );
    expect(result.upstreamMode).toBe("load_balance");
    expect(result.problems).toContainEqual({
      code: "EC-64",
      field: "upstreamMode",
      reason: "enum_invalid",
    });
  });

  it("`bootstrapDns` 非 IP 字面量 → EC-64 ip_literal_required", () => {
    const result = validateUpstreams(
      { upstreams: ["https://dns.example/dns-query"], bootstrapDns: ["dns.example"] },
      "encrypted",
    );
    expect(result.problems).toContainEqual({
      code: "EC-64",
      field: "bootstrapDns",
      reason: "ip_literal_required",
    });
  });

  it("`fallbackUpstreams` 非加密协议 → EC-64 unsafe_scheme", () => {
    const result = validateUpstreams(
      { upstreams: ["https://dns.example/dns-query"], fallbackUpstreams: ["http://dns.example"] },
      "encrypted",
    );
    expect(result.problems).toContainEqual({
      code: "EC-64",
      field: "fallbackUpstreams",
      reason: "unsafe_scheme",
    });
  });
});
