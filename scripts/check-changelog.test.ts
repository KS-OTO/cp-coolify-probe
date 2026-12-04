/**
 * check-changelog 路径规范化测试。
 *
 * 场景：中文路径在 git core.quotepath 默认行为下输出为带引号 + 八进制转义的
 * C 风格字符串，未规范化会导致 docs/ 豁免匹配失败（纯文档 PR 被误拦）。
 * 先例：PR #14 实测拦截（docs/后端全栈规划/制品制作与遗留问题.md）。
 */
import { describe, it, expect } from "bun:test";

const { normalizeGitPath } = await import("./check-changelog");

/** 按 git quotepath 规则反向构造带引号转义文本（避免源码硬编码八进制字面量） */
function toGitQuoted(path: string): string {
  let out = '"';
  for (const b of Buffer.from(path, "utf8")) {
    out += b >= 0x80 ? "\\" + b.toString(8).padStart(3, "0") : String.fromCharCode(b);
  }
  return out + '"';
}

describe("normalizeGitPath", () => {
  it("带引号 + 八进制转义的中文路径 → 还原 UTF-8 原文", () => {
    const quoted =
      '"docs/\\345\\220\\216\\347\\253\\257\\345\\205\\250\\346\\240\\210\\350\\247\\204\\345\\210\\222/\\345\\210\\266\\345\\223\\201\\345\\210\\266\\344\\275\\234\\344\\270\\216\\351\\201\\227\\347\\225\\231\\351\\227\\256\\351\\242\\230.md"';
    expect(normalizeGitPath(quoted)).toBe("docs/后端全栈规划/制品制作与遗留问题.md");
  });

  it("普通 ASCII 路径原样通过", () => {
    expect(normalizeGitPath("src/app/api/health/route.ts")).toBe("src/app/api/health/route.ts");
  });

  it('引号内含 git 转义字符（\\\\ 与 \\"）→ 正确还原', () => {
    expect(normalizeGitPath('"src/a\\\\b\\\"c.md"')).toBe('src/a\\b"c.md');
  });

  it("豁免判定覆盖 .agents/ 下的 skill 文档（PR #92 实测误拦修复）", () => {
    const { isExempt } = require("./check-changelog");
    expect(isExempt(".agents/skills/business-layering-skill/SKILL.md")).toBe(true);
  });

  it("豁免判定覆盖 tasks/ 计划台账（纯文档提交被误拦修复）", async () => {
    const { isExempt } = await import("./check-changelog");
    expect(isExempt("tasks/plan.md")).toBe(true);
    expect(isExempt("src/tasks/worker.ts")).toBe(false);
  });

  it("规范化后可命中 docs/ 豁免判定", async () => {
    const { isExempt } = await import("./check-changelog");
    const normalized = normalizeGitPath(toGitQuoted("docs/后端全栈规划/x.md"));
    expect(isExempt(normalized)).toBe(true);
  });
});
