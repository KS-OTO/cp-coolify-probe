/**
 * 分页游标运行时单测（契约 C-05）。
 *
 * 覆盖：加密往返、篡改/截断拒绝、密钥轮换失效、缺失密钥启动失败、
 * 宽容解码（非法游标 → null）。
 */
import { afterEach, beforeEach, describe, expect, it } from "bun:test";

import { CursorError } from "@/lib/contract/cursor";

import { decodeCursor, encodeCursor, resetCursorCodec, tryDecodeCursor } from "./cursor";

const SECRET = "cursor-runtime-secret-0123456789abcdef";
const ROTATED = "rotated-runtime-secret-fedcba9876543210";

beforeEach(() => {
  process.env.CURSOR_SECRET = SECRET;
  resetCursorCodec();
});

afterEach(() => {
  process.env.CURSOR_SECRET = SECRET;
  resetCursorCodec();
});

describe("encodeCursor / decodeCursor", () => {
  it("往返保真：载荷逐字段一致", () => {
    const token = encodeCursor({ v: 1, at: "2026-11-21T00:00:00.000Z", id: "rle_abc" });
    expect(token).not.toContain("|");
    expect(decodeCursor(token)).toEqual({
      v: 1,
      at: "2026-11-21T00:00:00.000Z",
      id: "rle_abc",
    });
  });

  it("同一载荷两次编码产生不同密文（随机 IV）", () => {
    const payload = { v: 1 as const, id: "rle_abc" };
    expect(encodeCursor(payload)).not.toBe(encodeCursor(payload));
  });

  it("密文被改写 → CursorError(decrypt_failed)", () => {
    const token = encodeCursor({ v: 1, id: "rle_abc" });
    const chars = [...token];
    const last = chars.length - 1;
    chars[last] = chars[last] === "A" ? "B" : "A";
    expect(() => decodeCursor(chars.join(""))).toThrow(CursorError);
  });

  it("截断游标 → CursorError(malformed)", () => {
    expect(() => decodeCursor("abc")).toThrow(CursorError);
  });

  it("密钥轮换后旧游标 → CursorError(decrypt_failed)", () => {
    const token = encodeCursor({ v: 1, id: "rle_abc" });
    process.env.CURSOR_SECRET = ROTATED;
    resetCursorCodec();
    let caught: unknown;
    try {
      decodeCursor(token);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(CursorError);
    expect((caught as CursorError).reason).toBe("decrypt_failed");
  });

  it("密钥缺失 → 抛错（不退化为明文游标）", () => {
    process.env.CURSOR_SECRET = "";
    resetCursorCodec();
    expect(() => encodeCursor({ v: 1, id: "rle_abc" })).toThrow(/CURSOR_SECRET/);
  });

  it("密钥长度不足 → 抛错", () => {
    process.env.CURSOR_SECRET = "short";
    resetCursorCodec();
    expect(() => encodeCursor({ v: 1, id: "rle_abc" })).toThrow(/CURSOR_SECRET/);
  });
});

describe("tryDecodeCursor", () => {
  it("未传 / 空串 → null", () => {
    expect(tryDecodeCursor(undefined)).toBeNull();
    expect(tryDecodeCursor(null)).toBeNull();
    expect(tryDecodeCursor("")).toBeNull();
  });

  it("明文游标 → null（不抛错）", () => {
    expect(tryDecodeCursor("2026-01-01T00:00:00Z|abc")).toBeNull();
  });

  it("合法游标 → 载荷", () => {
    const token = encodeCursor({ v: 1, i: "rle_1" });
    expect(tryDecodeCursor(token)).toEqual({ v: 1, i: "rle_1" });
  });
});
