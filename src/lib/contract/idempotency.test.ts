/**
 * 幂等键格式单测（C-12）。
 *
 * 只锁两件事：UUIDv7 的版本/变体位判定，以及请求头读取的归一化——
 * 两者错一个，端侧就会把 409/422 归错类。
 */
import { describe, expect, it } from "bun:test";

import { isUuidV7, readIdempotencyKey } from "./idempotency";

describe("isUuidV7", () => {
  it("接受版本 7 与 RFC 4122 变体（大小写不敏感）", () => {
    expect(isUuidV7("0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b")).toBe(true);
    expect(isUuidV7("0190A1B2-C3D4-7E5F-9A9B-0C1D2E3F4A5B")).toBe(true);
    expect(isUuidV7("  0190a1b2-c3d4-7e5f-ba9b-0c1d2e3f4a5b  ")).toBe(true);
  });

  it("拒绝 v4、错误变体与非 UUID", () => {
    expect(isUuidV7("d0f8e3a0-1b2c-4d5e-9f00-1a2b3c4d5e6f")).toBe(false);
    expect(isUuidV7("0190a1b2-c3d4-7e5f-7a9b-0c1d2e3f4a5b")).toBe(false);
    expect(isUuidV7("not-a-uuid")).toBe(false);
    expect(isUuidV7("")).toBe(false);
  });
});

describe("readIdempotencyKey", () => {
  it("缺失或空白 → null", () => {
    expect(readIdempotencyKey(new Headers())).toBeNull();
    expect(readIdempotencyKey(new Headers({ "Idempotency-Key": "   " }))).toBeNull();
  });

  it("归一化为小写并去空白（格式判定交给 isUuidV7）", () => {
    expect(readIdempotencyKey(new Headers({ "Idempotency-Key": " 00000000-0000-4000-8000-000000000001 " }))).toBe(
      "00000000-0000-4000-8000-000000000001",
    );
  });
});
