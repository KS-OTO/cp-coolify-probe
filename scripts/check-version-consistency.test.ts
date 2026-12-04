/**
 * 版本一致性校验测试（`@see docs/requirements/version-management.md` US-7）
 *
 * 覆盖点：SSoT 结构 / 格式非法 / 访问器被改写 / 旁路 import package.json /
 * OpenAPI 生成物漂移 / package.json 不一致仅提示（不阻断，裁定 #3）。
 */
import { describe, expect, it } from "bun:test";

import { checkVersionConsistency, type ConsistencyInput } from "./check-version-consistency";

/** 构造合法基线输入 */
function baseInput(overrides: Partial<ConsistencyInput> = {}): ConsistencyInput {
  return {
    versionFileRaw: '{\n  "version": "0.1.1"\n}\n',
    accessorRaw: 'import versionJson from "../../version.json";',
    packageJsonRaw: '{\n  "version": "0.1.1"\n}\n',
    generatedSpecRaw: JSON.stringify({ info: { version: "0.1.1" } }),
    packageJsonConsumers: [],
    ...overrides,
  };
}

describe("checkVersionConsistency", () => {
  it("全部一致 → 无违反项、无提示", () => {
    const report = checkVersionConsistency(baseInput());
    expect(report.violations).toEqual([]);
    expect(report.notices).toEqual([]);
  });

  it("version.json 缺失或结构非法 → 违反", () => {
    expect(checkVersionConsistency(baseInput({ versionFileRaw: null })).violations[0]).toContain("缺失");
    expect(checkVersionConsistency(baseInput({ versionFileRaw: '{"version": 123}' })).violations[0]).toContain("缺失");
    expect(checkVersionConsistency(baseInput({ versionFileRaw: "not json" })).violations[0]).toContain("缺失");
  });

  it("版本格式非法（v 前缀 / 两段 / 预发布）→ 违反并列明格式要求", () => {
    for (const invalid of ["v0.1.1", "0.1", "0.1.1-beta", "01.0.0"]) {
      const report = checkVersionConsistency(baseInput({ versionFileRaw: `{"version":"${invalid}"}` }));
      expect(report.violations.some((item) => item.includes("格式非法"))).toBe(true);
    }
  });

  it("访问器缺失或未以 version.json 为来源 → 违反", () => {
    expect(checkVersionConsistency(baseInput({ accessorRaw: null })).violations.some((v) => v.includes("缺失"))).toBe(
      true,
    );
    const report = checkVersionConsistency(baseInput({ accessorRaw: 'import packageJson from "../../package.json";' }));
    expect(report.violations.some((v) => v.includes("唯一读取点被改写"))).toBe(true);
  });

  it("旁路 import package.json → 违反并列出文件", () => {
    const report = checkVersionConsistency(
      baseInput({ packageJsonConsumers: ["src/lib/version.ts", "src/app/api/health/route.ts"] }),
    );
    expect(report.violations).toHaveLength(1);
    expect(report.violations[0]).toContain("src/app/api/health/route.ts");
    // 访问器自身不算旁路
    expect(report.violations[0]).not.toContain("src/lib/version.ts");
  });

  it("OpenAPI 生成物版本漂移 → 违反（spec 与 SSoT 不一致）", () => {
    const report = checkVersionConsistency(
      baseInput({ generatedSpecRaw: JSON.stringify({ info: { version: "2.1.1" } }) }),
    );
    expect(report.violations.some((v) => v.includes("info.version=2.1.1"))).toBe(true);
  });

  it("生成物缺失（尚未生成）不视为违反", () => {
    expect(checkVersionConsistency(baseInput({ generatedSpecRaw: null })).violations).toEqual([]);
  });

  it("package.json 版本不一致 → 仅提示，不阻断（裁定 #3：人工可只改 version.json）", () => {
    const report = checkVersionConsistency(baseInput({ packageJsonRaw: '{"version":"0.2.0"}' }));
    expect(report.violations).toEqual([]);
    expect(report.notices).toHaveLength(1);
    expect(report.notices[0]).toContain("发布流程会自动同步");
  });
});
