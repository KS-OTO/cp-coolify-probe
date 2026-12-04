/**
 * 不透明游标测试（C-05）。
 *
 * 关注外部可观察事实：往返可用、篡改失败、换密钥失败、明文不泄漏。
 */
import { describe, expect, it } from "bun:test";

import { CursorError, createCursorCodec } from "./cursor";

/** 测试密钥（≥32 字符；生产由 `CURSOR_SECRET` 注入） */
const SECRET = "cursor-test-secret-".padEnd(40, "0");
/** 另一把密钥（模拟轮换） */
const ROTATED = "rotated-cursor-secret-0123456789abcdef012345";

describe("游标编解码", () => {
  it("往返一致", () => {
    const codec = createCursorCodec(SECRET);
    const token = codec.encode({ v: 1, updatedAt: "2026-11-20T00:00:00.000Z", id: "abc" });
    expect(codec.decode(token)).toEqual({
      v: 1,
      updatedAt: "2026-11-20T00:00:00.000Z",
      id: "abc",
    });
  });

  it("同一载荷两次编码得到不同字符串（随机 IV）", () => {
    const codec = createCursorCodec(SECRET);
    const payload = { v: 1 as const, id: "abc" };
    expect(codec.encode(payload)).not.toBe(codec.encode(payload));
  });

  it("密文不含明文排序键（不透明）", () => {
    const codec = createCursorCodec(SECRET);
    const token = codec.encode({ v: 1, updatedAt: "2026-11-20T00:00:00.000Z" });
    const raw = Buffer.from(token, "base64url").toString("utf8");
    expect(token).not.toContain("updatedAt");
    expect(raw).not.toContain("updatedAt");
    expect(raw).not.toContain("2026-11-20");
  });

  it("篡改末位字节 → 解密失败", () => {
    const codec = createCursorCodec(SECRET);
    const token = codec.encode({ v: 1, id: "abc" });
    const chars = [...token];
    const last = chars[chars.length - 1] ?? "A";
    chars[chars.length - 1] = last === "A" ? "B" : "A";
    expect(() => codec.decode(chars.join(""))).toThrow(CursorError);
  });

  it("换密钥 → 旧游标不可用（契约 C-05 验收）", () => {
    const token = createCursorCodec(SECRET).encode({ v: 1, id: "abc" });
    try {
      createCursorCodec(ROTATED).decode(token);
      throw new Error("应当抛错");
    } catch (error) {
      expect(error).toBeInstanceOf(CursorError);
      expect((error as CursorError).reason).toBe("decrypt_failed");
    }
  });

  it("非法字符与截断 → malformed", () => {
    const codec = createCursorCodec(SECRET);
    expect(() => codec.decode("not base64!!")).toThrow(CursorError);
    expect(() => codec.decode("AAAA")).toThrow(CursorError);
  });

  it("密钥过短直接拒绝（避免弱密钥上线）", () => {
    expect(() => createCursorCodec("short")).toThrow(/CURSOR_SECRET/);
  });
});
