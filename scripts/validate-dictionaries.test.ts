import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

/**
 * validate-dictionaries v2 校验器测试。
 *
 * 覆盖：
 * - 纯函数单元测试（collectLeafKeys / compareLeafSets / compareLocaleParity /
 *   checkSourceStructure / extractDictionaryKey / checkTLocaleParity /
 *   checkLocalesDrift / scanContentFiles / loadDictionaries）
 * - 破坏性样例（缺 locale、无 default export、key 重复、产物奇偶不一致）
 * - 正常样例整体通过（validateContentFiles + validateDictionaryArtifacts）
 *
 * 使用临时 fixture 目录，避免依赖仓库真实内容文件与构建产物。
 */
import { afterAll, describe, expect, it } from "bun:test";

import {
  checkLocalesDrift,
  checkSourceStructure,
  checkTLocaleParity,
  collectLeafKeys,
  compareLeafSets,
  compareLocaleParity,
  extractDictionaryKey,
  loadDictionaries,
  scanContentFiles,
  validateContentFiles,
  validateDictionaryArtifacts,
} from "./validate-dictionaries";

/** 合法的新式内容声明（export default + key + 三语 t()）。 */
const VALID_CONTENT = `import { t, type Dictionary } from "intlayer";

const content = {
  key: "demo",
  content: {
    title: t({
      "zh-CN": "标题",
      "zh-HK": "標題",
      en: "Title",
    }),
  },
} satisfies Dictionary;

export default content;
`;

/** 三个语言常量。 */
const LOCALES = ["zh-CN", "zh-HK", "en"] as const;

/** 已创建的临时目录集合（测试结束统一清理）。 */
const tempDirs: string[] = [];

afterAll(async () => {
  await Promise.all(tempDirs.map((dir) => rm(dir, { recursive: true, force: true })));
});

/**
 * 构造临时 fixture 目录并登记清理。
 *
 * @param files - 相对路径 → 文件内容 映射
 * @returns 临时目录绝对路径
 */
async function makeFixture(files: Record<string, string>): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "i18n-validate-"));
  tempDirs.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    const absolute = join(dir, rel);
    await mkdir(dirname(absolute), { recursive: true });
    await writeFile(absolute, content);
  }
  return dir;
}

describe("checkSourceStructure / extractDictionaryKey", () => {
  it("正常样例应通过并提取到 key", () => {
    expect(checkSourceStructure(VALID_CONTENT)).toEqual([]);
    expect(extractDictionaryKey(VALID_CONTENT)).toBe("demo");
  });

  it("缺少 export default 应报错", () => {
    const bad = VALID_CONTENT.replace("export default content;", "");
    expect(checkSourceStructure(bad).join(" ")).toContain("export default");
  });

  it("缺少 key 声明应报错且提取不到 key", () => {
    const bad = VALID_CONTENT.replace('key: "demo",\n', "");
    expect(checkSourceStructure(bad).join(" ")).toContain("key");
    expect(extractDictionaryKey(bad)).toBeNull();
  });
});

describe("checkTLocaleParity（t() 三语键检查）", () => {
  it("三语齐备应通过", () => {
    expect(checkTLocaleParity(VALID_CONTENT)).toEqual([]);
  });

  it("缺失 locale 应报错（缺 locale 样例）", () => {
    const bad = VALID_CONTENT.replace('      "zh-CN": "标题",\n', "");
    const issues = checkTLocaleParity(bad);
    expect(issues.length).toBeGreaterThan(0);
    expect(issues.join(" ")).toContain("zh-CN");
  });

  it("多余 locale 应报错", () => {
    const bad = VALID_CONTENT.replace('      en: "Title",', '      en: "Title", fr: "Titre",');
    const issues = checkTLocaleParity(bad);
    expect(issues.length).toBeGreaterThan(0);
    expect(issues.join(" ")).toContain("fr");
  });

  it("值文本中的 en: 不应误判为 locale 键", () => {
    const source = 't({ "zh-CN": "a", "zh-HK": "b", en: "See en: guide" })';
    expect(checkTLocaleParity(source)).toEqual([]);
  });

  it("注释与字符串中的 t({ 不应被识别为 t() 调用", () => {
    const source = [
      '// t({ "zh-CN": "x", "zh-HK": "y", en: "z" })',
      'const s = "t({ a: 1 })";',
      'const ok = t({ "zh-CN": "x", "zh-HK": "y", en: "z" });',
    ].join("\n");
    expect(checkTLocaleParity(source)).toEqual([]);
  });

  it("嵌套内容对象中的普通键不应被误判为 locale", () => {
    const source = `t({
  "zh-CN": { title: "标题", nested: { deep: "值" } },
  "zh-HK": { title: "標題", nested: { deep: "值" } },
  en: { title: "Title", nested: { deep: "value" } },
})`;
    expect(checkTLocaleParity(source)).toEqual([]);
  });
});

describe("collectLeafKeys / compareLeafSets / compareLocaleParity", () => {
  it("应递归收集嵌套对象的 leaf 路径", () => {
    const leaves = collectLeafKeys({ a: "x", b: { c: "y", d: { e: "z" } } });
    expect(leaves).toEqual(["a", "b.c", "b.d.e"]);
  });

  it("空对象应视为一个 leaf", () => {
    expect(collectLeafKeys({ a: {} })).toEqual(["a"]);
  });

  it("compareLeafSets 应返回缺失与多余项", () => {
    const baseline = ["a", "b", "c"];
    const candidate = ["b", "c", "d"];
    const diff = compareLeafSets(baseline, candidate);
    expect(diff.missing).toEqual(["a"]);
    expect(diff.extra).toEqual(["d"]);
  });

  it("compareLocaleParity 奇偶一致应通过", () => {
    const translation: Record<string, unknown> = {
      "zh-CN": { title: "标题" },
      "zh-HK": { title: "標題" },
      en: { title: "Title" },
    };
    expect(compareLocaleParity(translation)).toEqual([]);
  });

  it("compareLocaleParity 奇偶不一致应报缺失/多余（产物奇偶不一致样例）", () => {
    const translation: Record<string, unknown> = {
      "zh-CN": { title: "标题", description: "描述" },
      "zh-HK": { title: "標題" },
      en: { title: "Title", extra: "Extra" },
    };
    const issues = compareLocaleParity(translation);
    expect(issues.length).toBeGreaterThan(0);
    const all = JSON.stringify(issues);
    expect(all).toContain("zh-HK");
    expect(all).toContain("description");
    expect(all).toContain("en");
    expect(all).toContain("extra");
  });
});

describe("checkLocalesDrift（白名单漂移校验）", () => {
  it("语言集合一致应通过", () => {
    expect(checkLocalesDrift([...LOCALES], [...LOCALES])).toEqual([]);
  });

  it("APP_LOCALES 多出语言应报错", () => {
    const issues = checkLocalesDrift([...LOCALES], [...LOCALES, "fr"]);
    expect(issues.join(" ")).toContain("fr");
  });

  it("intlayer.config.ts 多出语言应报错", () => {
    const issues = checkLocalesDrift([...LOCALES, "fr"], [...LOCALES]);
    expect(issues.join(" ")).toContain("fr");
  });
});

describe("scanContentFiles / loadDictionaries", () => {
  it("应扫描出目录下全部 content 文件", async () => {
    const dir = await makeFixture({
      "a.content.ts": VALID_CONTENT,
      "nested/b.content.tsx": VALID_CONTENT,
      "ignored.ts": VALID_CONTENT,
    });
    const files = await scanContentFiles(dir);
    expect(files.toSorted()).toEqual(["a.content.ts", "nested/b.content.tsx"]);
  });

  it("应读取翻译型字典并跳过其他节点类型", async () => {
    const dir = await makeFixture({
      "demo.json": JSON.stringify({
        key: "demo",
        content: {
          nodeType: "translation",
          translation: { "zh-CN": { title: "标题" }, "zh-HK": { title: "標題" }, en: { title: "Title" } },
        },
      }),
      "other.json": JSON.stringify({ key: "other", content: { nodeType: "file", file: {} } }),
      "readme.md": "# not json",
    });
    const dictionaries = await loadDictionaries(dir);
    expect(dictionaries).toHaveLength(1);
    expect(dictionaries[0]?.key).toBe("demo");
    expect(Object.keys(dictionaries[0]?.translation ?? {}).toSorted()).toEqual([...LOCALES].toSorted());
  });

  it("目录不存在应返回空数组", async () => {
    const dictionaries = await loadDictionaries(join(tmpdir(), "no-such-dir-xyz"));
    expect(dictionaries).toEqual([]);
  });
});

describe("validateContentFiles（内容文件整体校验）", () => {
  it("正常样例应通过", async () => {
    const dir = await makeFixture({ "demo.content.ts": VALID_CONTENT });
    expect(await validateContentFiles(dir)).toEqual([]);
  });

  it("无 default export 应报错（无 default export 样例）", async () => {
    const legacy = `import { t } from "intlayer";
export const legacyContent = t({
  "zh-CN": { title: "旧式" },
  "zh-HK": { title: "舊式" },
  en: { title: "Legacy" },
});
`;
    const dir = await makeFixture({ "legacy.content.ts": legacy });
    const issues = await validateContentFiles(dir);
    expect(issues.join(" ")).toContain("export default");
  });

  it("key 重复应报错（key 重复样例）", async () => {
    const dir = await makeFixture({
      "a.content.ts": VALID_CONTENT,
      "b.content.ts": VALID_CONTENT.replace('key: "demo",', 'key: "demo",'),
    });
    const issues = await validateContentFiles(dir);
    expect(issues.join(" ")).toContain("重复");
    expect(issues.join(" ")).toContain("demo");
  });

  it("缺 locale 应报错", async () => {
    const bad = VALID_CONTENT.replace('      "zh-CN": "标题",\n', "");
    const dir = await makeFixture({ "demo.content.ts": bad });
    const issues = await validateContentFiles(dir);
    expect(issues.join(" ")).toContain("zh-CN");
  });
});

describe("validateDictionaryArtifacts（构建产物整体校验）", () => {
  it("正常产物应通过", async () => {
    const dir = await makeFixture({
      "demo.json": JSON.stringify({
        key: "demo",
        content: {
          nodeType: "translation",
          translation: { "zh-CN": { title: "标题" }, "zh-HK": { title: "標題" }, en: { title: "Title" } },
        },
      }),
    });
    expect(await validateDictionaryArtifacts(dir, [...LOCALES])).toEqual([]);
  });

  it("产物缺少整个 locale 应报错（缺 locale 样例）", async () => {
    const dir = await makeFixture({
      "demo.json": JSON.stringify({
        key: "demo",
        content: {
          nodeType: "translation",
          translation: { "zh-CN": { title: "标题" }, "zh-HK": { title: "標題" } },
        },
      }),
    });
    const issues = await validateDictionaryArtifacts(dir, [...LOCALES]);
    expect(issues.join(" ")).toContain("en");
  });

  it("产物含未声明语言应报错", async () => {
    const dir = await makeFixture({
      "demo.json": JSON.stringify({
        key: "demo",
        content: {
          nodeType: "translation",
          translation: {
            "zh-CN": { title: "标题" },
            "zh-HK": { title: "標題" },
            en: { title: "Title" },
            fr: { title: "Titre" },
          },
        },
      }),
    });
    const issues = await validateDictionaryArtifacts(dir, [...LOCALES]);
    expect(issues.join(" ")).toContain("fr");
  });

  it("产物奇偶不一致应报错（产物奇偶不一致样例）", async () => {
    const dir = await makeFixture({
      "demo.json": JSON.stringify({
        key: "demo",
        content: {
          nodeType: "translation",
          translation: {
            "zh-CN": { title: "标题", description: "描述" },
            "zh-HK": { title: "標題" },
            en: { title: "Title", extra: "Extra" },
          },
        },
      }),
    });
    const issues = await validateDictionaryArtifacts(dir, [...LOCALES]);
    const all = issues.join(" ");
    expect(all).toContain("zh-HK");
    expect(all).toContain("description");
    expect(all).toContain("extra");
  });
});
