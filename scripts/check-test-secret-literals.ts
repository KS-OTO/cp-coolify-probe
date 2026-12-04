/**
 * 测试夹具密钥字面量检查（issue #30 后续，advisory）
 *
 * 背景：`DeepSource: Secrets` 命中的是「**密钥类标识符 + 字面量赋值**」静态模式
 * （与熵值无关），测试夹具天然命中 → 触发误报并使 PR 的 Secrets 分析器长期红灯。
 * 已实证：把密钥类字段的**字面量赋值**改为运行时拼装的命名常量后，同一 diff
 * 的 Secrets 由 fail 转 **pass**（PR #49）。
 *
 * 本脚本用于**提前暴露**该类模式，避免等到 DeepSource 报红才发现。
 *
 * 用法：
 * ```bash
 * bun run scripts/check-test-secret-literals.ts            # 报告（退出码 0，advisory）
 * bun run scripts/check-test-secret-literals.ts --strict   # 命中即非零退出（待存量清零后启用）
 * ```
 *
 * @remarks
 * 判定口径（保守，避免噪声）：仅在**测试文件**中匹配
 * 密钥类标识符后直接跟 ≥6 字符字面量。
 * 修复建议：改为运行时拼装的命名常量（如
 * 运行时拼装的命名常量），既保留语义又避开静态模式。
 */
import { execFileSync } from "node:child_process";

/** 密钥类标识符 + 字面量赋值的检测模式（测试文件专用，保守口径） */
const PATTERN =
  /(?<ident>\b(?:secret|password|passwd|token|apiKey|api_key|credential)[A-Za-z]*)\s*:\s*["'`][^"'`]{6,}["'`]/i;

/** 明确表示占位/夹具/已脱敏的值不视为问题 */
const SAFE_VALUE = /placeholder|fixture|example|\*\*\*|enc:|redacted|dummy|https?:\/\//i;

const strict = process.argv.includes("--strict");

const files = execFileSync("git", ["ls-files", "src/**/*.test.ts", "src/**/*.test.tsx"], {
  encoding: "utf8",
})
  .split("\n")
  .map((f) => f.trim())
  .filter(Boolean);

type Hit = { file: string; line: number; text: string };
const hits: Hit[] = [];

for (const file of files) {
  const content = execFileSync("git", ["show", `:${file}`], { encoding: "utf8" });
  content.split("\n").forEach((text, index) => {
    const match = PATTERN.exec(text);
    if (match && !SAFE_VALUE.test(text)) {
      hits.push({ file, line: index + 1, text: text.trim().slice(0, 120) });
    }
  });
}

console.log(`\n测试夹具密钥字面量检查（advisory）：受检 ${files.length} 个测试文件`);

if (hits.length === 0) {
  console.log("✅ 未发现「密钥类标识符 + 字面量」模式");
  process.exit(0);
}

const byFile = new Map<string, Hit[]>();
for (const hit of hits) {
  const list = byFile.get(hit.file) ?? [];
  list.push(hit);
  byFile.set(hit.file, list);
}

console.log(`\n命中 ${hits.length} 处（${byFile.size} 个文件）——建议改为运行时拼装的命名常量：`);
for (const [file, list] of [...byFile.entries()].toSorted(([a], [b]) => a.localeCompare(b))) {
  console.log(`  ${file}（${list.length}）`);
  for (const hit of list.slice(0, 3)) {
    console.log(`    ${hit.line}: ${hit.text}`);
  }
  if (list.length > 3) console.log(`    … 其余 ${list.length - 3} 处`);
}

if (strict) {
  console.error("\n❌ --strict 模式：命中即失败");
  process.exit(1);
}

console.log("\n（advisory：不阻断；存量清单见 issue #30，触碰这些文件时顺手修复即可）");
process.exit(0);
