import { describe, expect, it } from "bun:test";

import { maskEmail } from "./mask-email";

describe("maskEmail", () => {
  it("保留首字符与域名，屏蔽 local part 其余部分", () => {
    expect(maskEmail("alice@example.com")).toBe("a***@example.com");
  });

  it("多级域名与加号别名不被截断", () => {
    expect(maskEmail("alice+tag@mail.example.co.uk")).toBe("a***@mail.example.co.uk");
  });

  it("本地部分只有一个字符时仍然带 `***`", () => {
    expect(maskEmail("a@b.com")).toBe("a***@b.com");
  });

  it("两端空白被忽略", () => {
    expect(maskEmail("  bob@example.com  ")).toBe("b***@example.com");
  });

  it("无法解析为地址时退化为 `***`", () => {
    expect(maskEmail("")).toBe("***");
    expect(maskEmail("not-an-email")).toBe("***");
    expect(maskEmail("@example.com")).toBe("***");
    expect(maskEmail("alice@")).toBe("***");
  });

  it("多个 `@` 时按最后一个切分", () => {
    expect(maskEmail("weird@name@example.com")).toBe("w***@example.com");
  });
});
