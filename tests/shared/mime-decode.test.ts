/**
 * tests/shared/mime-decode 单测（A-09 正文断言的解码正确性）。
 */
import { describe, it, expect } from "bun:test";

import { decodePartContent, decodeQuotedPrintable, extractTextBody } from "./mime-decode";

describe("decodeQuotedPrintable", () => {
  it("软换行 =\\r\\n 移除", () => {
    expect(decodeQuotedPrintable("line one=\r\nline two")).toBe("line oneline two");
  });

  it("=XX 十六进制转义（=3D 等号、=26 与号）", () => {
    expect(decodeQuotedPrintable("url?a=3D1&b=3D2")).toBe("url?a=1&b=2");
    expect(decodeQuotedPrintable("=E9=AA=8C")).toBe("验");
  });
});

describe("decodePartContent", () => {
  it("base64 编码正文解码", () => {
    const b64 = Buffer.from("verify-email?token=abc", "utf8").toString("base64");
    expect(decodePartContent(b64, "base64")).toBe("verify-email?token=abc");
  });

  it("quoted-printable 编码正文解码", () => {
    expect(decodePartContent("a=3Db", "quoted-printable")).toBe("a=b");
  });

  it("7bit/缺省原样返回", () => {
    expect(decodePartContent("plain text", undefined)).toBe("plain text");
    expect(decodePartContent("plain", "7Bit")).toBe("plain");
  });
});

describe("extractTextBody", () => {
  it("仅拼接 text/* Part，跳过附件，兼容 Header 大小写", () => {
    const body = extractTextBody([
      {
        Headers: { "Content-Type": ["text/plain; charset=utf-8"], "content-transfer-encoding": ["base64"] },
        Content: Buffer.from("hello").toString("base64"),
      },
      {
        Headers: { "content-type": ["text/html"], "Content-Transfer-Encoding": ["quoted-printable"] },
        Content: "url=3Dx",
      },
      {
        Headers: {
          "content-type": ["application/octet-stream"],
          "content-disposition": ["attachment; filename=a.pdf"],
        },
        Content: "ZGF0YQ==",
      },
    ]);
    expect(body).toContain("hello");
    expect(body).toContain("url=x");
    expect(body).not.toContain("ZGF0YQ");
  });

  it("无 text Part → 空串", () => {
    expect(extractTextBody([{ Headers: { "content-type": ["image/png"] }, Content: "xxx" }])).toBe("");
  });

  it("Content 缺失容错", () => {
    expect(extractTextBody([{ Headers: { "content-type": ["text/plain"] } }])).toBe("");
  });
});
