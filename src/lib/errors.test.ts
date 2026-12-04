/**
 * errnoCode 单测（issue #210）。
 */
import { describe, expect, it } from "bun:test";

import { errnoCode } from "./errors";

describe("errnoCode", () => {
  it("读取 Node errno code", () => {
    expect(errnoCode({ code: "ENOENT" })).toBe("ENOENT");
    expect(errnoCode(new Error("x"))).toBeUndefined();
    expect(errnoCode(null)).toBeUndefined();
    expect(errnoCode({ code: 1 })).toBeUndefined();
  });
});
