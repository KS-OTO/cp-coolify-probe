/**
 * CSV 导出工具测试（管理端「导出当前页」）。
 *
 * 验收：RFC 4180 转义（逗号/引号/换行）、空值空串、UTF-8 BOM、行分隔。
 */
import { describe, expect, it } from "bun:test";

import { toCsv } from "./csv";

/** CRLF 行分隔（避免源码里出现裸换行字面量） */
const CRLF = String.fromCharCode(13, 10);
/** 单元格内换行（源码内不写裸换行） */
const LF = String.fromCharCode(10);

describe("toCsv", () => {
  it("输出 BOM + 表头 + 数据行（CRLF 分隔）", () => {
    const csv = toCsv([
      ["姓名", "手机号"],
      ["张三", "18228523819"],
    ]);

    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toBe(`\uFEFF姓名,手机号${CRLF}张三,18228523819${CRLF}`);
  });

  it("含逗号 / 引号 / 换行的单元格加引号并双写引号", () => {
    const csv = toCsv([["a,b", 'say "hi"', `line${LF}break`]]);

    expect(csv).toBe(`\uFEFF"a,b","say ""hi""","line${LF}break"${CRLF}`);
  });

  it("空值（null/undefined）渲染为空串", () => {
    expect(toCsv([[null, undefined, 0]])).toBe(`\uFEFF,,0${CRLF}`);
  });
});
