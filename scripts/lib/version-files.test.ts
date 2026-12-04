/**
 * 版本文件读写纯函数测试（`@see docs/requirements/version-management.md`）
 *
 * - US-6：发布提交只允许改动版本文件（防注入闸门）
 * - US-7：`package.json#version` 由发布流程同步，且不破坏既有格式化
 */
import { describe, expect, it } from "bun:test";

import { applyVersionToPackageJson, assertVersionOnlyChanges, renderVersionFile } from "./version-files";

describe("assertVersionOnlyChanges（发布提交越界闸门）", () => {
  it("仅版本文件 → 通过", () => {
    expect(assertVersionOnlyChanges(["version.json"])).toEqual({ ok: true });
    expect(assertVersionOnlyChanges(["package.json", "version.json"])).toEqual({ ok: true });
  });

  it("含其他文件 → 拒绝并给出越界清单", () => {
    expect(assertVersionOnlyChanges(["version.json", "src/index.ts", ".github/workflows/ci.yml"])).toEqual({
      ok: false,
      unexpected: ["src/index.ts", ".github/workflows/ci.yml"],
    });
  });

  it("空改动集合视为合法（无内容可提交时由调用方另行判定）", () => {
    expect(assertVersionOnlyChanges([])).toEqual({ ok: true });
  });
});

describe("renderVersionFile", () => {
  it("输出 2 空格缩进 + 结尾换行", () => {
    expect(renderVersionFile("1.2.3")).toBe('{\n  "version": "1.2.3"\n}\n');
  });
});

describe("applyVersionToPackageJson", () => {
  const source = `{
  "name": "open-template-base",
  "version": "0.1.1",
  "private": true,
  "dependencies": {
    "next": "16.3.4"
  }
}
`;

  it("只替换顶层 version，保留其余字段与顺序", () => {
    const result = applyVersionToPackageJson(source, "0.1.2");
    expect(result.ok).toBe(true);
    const content = result.ok ? result.content : "";
    expect(content).toContain('  "version": "0.1.2",');
    expect(content).toContain('  "name": "open-template-base",');
    expect(content).toContain('    "next": "16.3.4"');
    // 仅一处变化
    expect(content.split("\n").length).toBe(source.split("\n").length);
  });

  it("命中 0 处 → 失败并给出原因（不产出半成品）", () => {
    const result = applyVersionToPackageJson('{\n  "name": "x"\n}\n', "0.1.2");
    expect(result.ok).toBe(false);
    expect(result.ok === false ? result.reason : "").toContain("定位失败");
  });

  it("命中多处 → 失败（拒绝歧义替换）", () => {
    const result = applyVersionToPackageJson(
      '{\n  "version": "0.1.1",\n  "nested": {\n  "version": "9.9.9"\n}\n}\n',
      "0.1.2",
    );
    expect(result.ok).toBe(false);
    expect(result.ok === false ? result.reason : "").toContain("命中 2 处");
  });
});
