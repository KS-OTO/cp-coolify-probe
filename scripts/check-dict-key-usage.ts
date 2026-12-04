/**
 * 字典键消费校验（issue #38，advisory）
 *
 * 背景：`i18n:validate` 只校验 key 唯一性 / 三语奇偶 / 白名单漂移，**不校验 key 是否被消费**。
 * 本轮实证：`admin/oauth-providers/[providerId]/roles/page.content.ts` 的
 * `optionRoleNormalUser` / `optionRolePaidUser` 在页面改为运行时角色目录后成为死键，
 * 只能靠人工审查发现（已在 PR #49 删除）。
 *
 * 本脚本对每个 `*.content.ts` 声明的 key，在**非字典源文件**中搜索引用，
 * 输出未被消费的 key 清单。
 *
 * 用法：
 * ```bash
 * bun run scripts/check-dict-key-usage.ts            # 报告（退出码 0，advisory）
 * bun run scripts/check-dict-key-usage.ts --strict   # 存在未消费 key 即非零退出
 * ```
 *
 * @remarks
 * 判定为启发式（保守）：key 视为被消费，只要源码中出现以下任一形式
 * `.<末段>`、`["<完整 key>"]`、`"<完整 key>"`、`["<末段>"]`。
 * 因此**不会**把动态拼 key 的场景误报为死键（宁漏勿误）；动态拼接的 key 需人工确认。
 */
import { execFileSync } from "node:child_process";

/** 结构性/元数据键（由 intlayer CLI 消费） */
const IGNORED_KEY_PATTERNS = [/^_/, /^__/];

/**
 * 动态消费白名单（**必须注明理由**）：这些文件的键由运行时代码按语义映射消费，
 * 启发式扫描无法看到引用点，属已知误报源。
 */
const DYNAMIC_CONSUMPTION_ALLOWLIST: { filePattern: RegExp; reason: string }[] = [
  {
    filePattern: /auth-feedback\.content\.ts$/,
    reason: "错误码→文案映射由运行时按 BetterFetchError.code 动态取值（src/lib/auth/errors.ts）",
  },
  {
    filePattern: /layout\.content\.ts$/,
    reason: "语言名/用户菜单文案按 LOCALE_NAME_KEYS 与菜单项键动态取值",
  },
  {
    filePattern: /admin-pages\.content\.ts$/,
    reason: "OAuth endpoint 必填文案按 `admin-pages.${field}Required` 模板动态取值",
  },
];

const strict = process.argv.includes("--strict");

/** 读取 git 跟踪文件内容（避免工作树噪声） */
function show(file: string): string {
  return execFileSync("git", ["show", `:${file}`], { encoding: "utf8" });
}

const allFiles = execFileSync("git", ["ls-files", "src/**/*.ts", "src/**/*.tsx"], {
  encoding: "utf8",
})
  .split("\n")
  .map((f) => f.trim())
  .filter(Boolean);

const contentFiles = allFiles.filter((f) => f.endsWith(".content.ts"));
const consumerFiles = allFiles.filter(
  (f) => !f.endsWith(".content.ts") && !f.endsWith(".test.ts") && !f.endsWith(".test.tsx"),
);

/** 消费侧全文（一次性读入，逐 key 匹配） */
const consumerText = consumerFiles
  .map((f) => {
    try {
      return show(f);
    } catch {
      return "";
    }
  })
  .join("\n");

type DeadKey = { file: string; key: string };
const dead: DeadKey[] = [];
let totalKeys = 0;

for (const file of contentFiles) {
  const text = show(file);
  // 1) 扁平键：`"ns.key":`
  const flatKeys = [...text.matchAll(/"([a-zA-Z0-9_-]+\.[a-zA-Z0-9_.-]+)"\s*:/g)].map((m) => m[1]!);
  // 2) 驼峰键：`keyName: t({` / `keyName: {`
  const camelKeys = [...text.matchAll(/^\s{2,}([a-zA-Z][a-zA-Z0-9_]*)\s*:\s*(?:t\(|\{)/gm)].map(
    (m) => m[1]!,
  );

  if (DYNAMIC_CONSUMPTION_ALLOWLIST.some((entry) => entry.filePattern.test(file))) continue;

  for (const key of new Set([...flatKeys, ...camelKeys])) {
    if (IGNORED_KEY_PATTERNS.some((re) => re.test(key))) continue;
    totalKeys++;
    const last = key.split(".").pop() ?? key;
    const used =
      consumerText.includes(`.${last}`) ||
      consumerText.includes(`["${key}"]`) ||
      consumerText.includes(`"${key}"`) ||
      consumerText.includes(`["${last}"]`);
    if (!used) dead.push({ file, key });
  }
}

console.log(`\n字典键消费校验（advisory）：${contentFiles.length} 个字典文件 / ${totalKeys} 个键`);

if (dead.length === 0) {
  console.log("✅ 所有字典键均被源码消费");
  process.exit(0);
}

const byFile = new Map<string, string[]>();
for (const item of dead) {
  const list = byFile.get(item.file) ?? [];
  list.push(item.key);
  byFile.set(item.file, list);
}

console.log(`\n未被消费的键 ${dead.length} 个（${byFile.size} 个文件）：`);
for (const [file, keys] of [...byFile.entries()].toSorted(([a], [b]) => a.localeCompare(b))) {
  console.log(`  ${file}`);
  for (const key of keys) console.log(`    - ${key}`);
}

if (strict) {
  console.error("\n❌ --strict 模式：存在未消费的字典键");
  process.exit(1);
}

console.log("\n（advisory：不阻断；确认属动态拼接的键可加入脚本的白名单并注明理由）");
process.exit(0);
