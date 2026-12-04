/**
 * JSONL 校验器单测（issue #110 §6.1）。
 *
 * 覆盖：合法/非法行、BOM、超限（大小/行数/单行）、嵌套深度、
 * `__proto__` 污染、sha256 幂等、行号定位。
 */
import { describe, expect, it } from "bun:test";

import { validateJsonl } from "./jsonl";
import { RULE_DATA_MAX_BYTES, RULE_DATA_MAX_DEPTH, RULE_DATA_MAX_LINES } from "./quota";

const enc = (text: string): Uint8Array => new TextEncoder().encode(text);

function expectCode(promise: Promise<unknown>, code: string, line?: number): void {
  return expect(promise).rejects.toMatchObject({
    name: "JsonlValidationError",
    code,
    ...(line !== undefined ? { line } : {}),
  });
}

describe("validateJsonl", () => {
  it("合法 JSONL：返回 sha256 与行数；sha256 幂等", async () => {
    const bytes = enc('{"a":1}\n{"b":[1,2]}\n{"c":{"d":"x"}}');
    const first = await validateJsonl(bytes);
    const second = await validateJsonl(bytes);
    expect(first.lineCount).toBe(3);
    expect(first.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(second.sha256).toBe(first.sha256);
  });

  it("末行无换行符亦可；CRLF 容忍", async () => {
    expect((await validateJsonl(enc('{"a":1}'))).lineCount).toBe(1);
    expect((await validateJsonl(enc('{"a":1}\r\n{"b":2}\r\n'))).lineCount).toBe(2);
  });

  it("空内容 / 仅换行 → JSONL_EMPTY", async () => {
    await expectCode(validateJsonl(enc("")), "JSONL_EMPTY");
    await expectCode(validateJsonl(enc("\n")), "JSONL_EMPTY");
  });

  it("UTF-8 BOM → JSONL_BOM", async () => {
    await expectCode(validateJsonl(new Uint8Array([0xef, 0xbb, 0xbf, ...enc('{"a":1}')])), "JSONL_BOM");
  });

  it("非法 UTF-8 字节 → JSONL_INVALID_UTF8", async () => {
    await expectCode(validateJsonl(new Uint8Array([0xff, 0xfe, 0x7b, 0x7d])), "JSONL_INVALID_UTF8");
  });

  it("超过 5MB → JSONL_TOO_LARGE", async () => {
    const big = enc('{"pad":"' + "x".repeat(RULE_DATA_MAX_BYTES) + '"}');
    await expectCode(validateJsonl(big), "JSONL_TOO_LARGE");
  });

  it("超过 10000 行 → JSONL_TOO_MANY_LINES", async () => {
    const lines = Array.from({ length: RULE_DATA_MAX_LINES + 1 }, () => '{"a":1}');
    await expectCode(validateJsonl(enc(lines.join("\n"))), "JSONL_TOO_MANY_LINES");
  });

  it("单行超 64KB → JSONL_LINE_TOO_LARGE（带行号）", async () => {
    const long = enc('{"pad":"' + "x".repeat(64 * 1024 + 1) + '"}\n{"a":1}');
    await expectCode(validateJsonl(long), "JSONL_LINE_TOO_LARGE", 1);
  });

  it("非对象行（数组/标量/空行）→ JSONL_NOT_OBJECT（带行号）", async () => {
    await expectCode(validateJsonl(enc('{"a":1}\n[1,2]')), "JSONL_NOT_OBJECT", 2);
    await expectCode(validateJsonl(enc('{"a":1}\n"str"')), "JSONL_NOT_OBJECT", 2);
    // 末行换行符可选（文档 §2.3）：'{"a":1}\n' 合法
    expect((await validateJsonl(enc('{"a":1}\n'))).lineCount).toBe(1);
    await expectCode(validateJsonl(enc('{"a":1}\n\n{"b":2}')), "JSONL_INVALID_LINE", 2);
  });

  it("畸形 JSON 行 → JSONL_INVALID_LINE（带行号）", async () => {
    await expectCode(validateJsonl(enc('{"a":1}\n{"b":')), "JSONL_INVALID_LINE", 2);
  });

  it("__proto__ 键 → JSONL_PROTO_POLLUTION（嵌套层同样拒绝）", async () => {
    await expectCode(validateJsonl(enc('{"__proto__":{"x":1}}')), "JSONL_PROTO_POLLUTION", 1);
    await expectCode(validateJsonl(enc('{"a":{"__proto__":{}}}')), "JSONL_PROTO_POLLUTION", 1);
  });

  it("嵌套深度超限 → JSONL_TOO_DEEP", async () => {
    // 深度 = RULE_DATA_MAX_DEPTH + 若干层的嵌套对象
    const deep = '{"a":'.repeat(RULE_DATA_MAX_DEPTH + 2) + "1" + "}".repeat(RULE_DATA_MAX_DEPTH + 2);
    await expectCode(validateJsonl(enc(deep)), "JSONL_TOO_DEEP", 1);
  });

  it("恰好处于深度上限内 → 通过", async () => {
    const ok = '{"a":'.repeat(RULE_DATA_MAX_DEPTH - 1) + "1" + "}".repeat(RULE_DATA_MAX_DEPTH - 1);
    expect((await validateJsonl(enc(ok))).lineCount).toBe(1);
  });

  it("错误实例的 message 不回显内容片段（模糊化）", async () => {
    const secret = "super-secret-rule-content-token-xyz";
    try {
      await validateJsonl(enc(secret));
      expect.unreachable();
    } catch (e) {
      expect((e as Error).message).not.toContain(secret);
    }
  });
});
