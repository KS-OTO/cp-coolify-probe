/**
 * 标识生成测试（C-22 的 id 规则）。
 */
import { describe, expect, it } from "bun:test";

import {
  ID_PREFIXES,
  ULID_LENGTH,
  decodeCrockford128,
  encodeCrockford128,
  isValidUlid,
  parsePrefixedId,
  prefixedId,
  ulid,
  ulidTime,
} from "./id";

describe("ULID", () => {
  it("长度 26、字符集为 Crockford base32（无 I/L/O/U）", () => {
    const value = ulid(1_700_000_000_000, () => 0.5);
    expect(value).toHaveLength(ULID_LENGTH);
    expect(value).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(isValidUlid(value)).toBe(true);
  });

  it("时间位可还原（排障用）", () => {
    const now = 1_700_000_000_000;
    expect(ulidTime(ulid(now, () => 0.1))).toBe(now);
  });

  it("同一毫秒内连续生成单调递增", () => {
    const now = 1_700_000_000_000;
    const first = ulid(now, () => 0.2);
    const second = ulid(now, () => 0.2);
    expect(second > first).toBe(true);
  });

  it("时间越界直接拒绝（避免静默截断）", () => {
    expect(() => ulid(-1)).toThrow(RangeError);
    expect(() => ulid(2 ** 49)).toThrow(RangeError);
  });

  it("非法字符（含小写/易混字符）不被接受", () => {
    expect(isValidUlid("01ARZ3NDEKTSV4RRFFQ69G5FAV")).toBe(true);
    expect(isValidUlid("01arz3ndektsv4rrffq69g5fav")).toBe(false);
    expect(isValidUlid("01ARZ3NDEKTSV4RRFFQ69G5FAI")).toBe(false);
  });
});

describe("带前缀标识", () => {
  it("每类前缀都生成合法标识", () => {
    for (const kind of Object.keys(ID_PREFIXES) as (keyof typeof ID_PREFIXES)[]) {
      const id = prefixedId(kind, 1_700_000_000_000, () => 0.3);
      expect(id.startsWith(ID_PREFIXES[kind])).toBe(true);
      expect(parsePrefixedId(id, kind)).not.toBeNull();
    }
  });

  it("前缀与类型不匹配时解析失败", () => {
    const policyId = prefixedId("policy", 1_700_000_000_000, () => 0.4);
    expect(parsePrefixedId(policyId, "device")).toBeNull();
    expect(parsePrefixedId(policyId)?.kind).toBe("policy");
  });

  it("未知前缀与截断体解析失败", () => {
    expect(parsePrefixedId("xx_01ARZ3NDEKTSV4RRFFQ69G5FAV")).toBeNull();
    expect(parsePrefixedId("pp_short")).toBeNull();
  });
});

describe("128 bit Crockford 编解码", () => {
  it("全零与全 0xff 均能往返，长度为 26", () => {
    const zero = new Uint8Array(16);
    expect(encodeCrockford128(zero)).toBe("0".repeat(26));
    expect(decodeCrockford128("0".repeat(26))).toEqual(zero);

    const ones = new Uint8Array(16).fill(0xff);
    const encoded = encodeCrockford128(ones);
    expect(encoded).toHaveLength(26);
    expect(encoded).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    // 26 位 = 130 bit，最高位只承载 3 bit
    expect(encoded[0]).toBe("7");
    expect(decodeCrockford128(encoded)).toEqual(ones);
  });

  it("随机样本往返一致，非法输入返回 null", () => {
    for (let round = 0; round < 32; round += 1) {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      const encoded = encodeCrockford128(bytes);
      expect(encoded).toMatch(/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/);
      expect(decodeCrockford128(encoded)).toEqual(bytes);
    }
    expect(decodeCrockford128("I".repeat(26))).toBeNull();
    expect(decodeCrockford128("0".repeat(25))).toBeNull();
  });

  it("超出 128 bit 的值拒绝解码", () => {
    expect(decodeCrockford128(`Z${"0".repeat(25)}`)).toBeNull();
  });
});
