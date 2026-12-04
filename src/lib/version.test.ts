/**
 * 版本访问器测试（`@see docs/requirements/version-management.md`）
 *
 * - US-7：版本号唯一读取点，值来自 version.json（SSoT），纯数值无 v 前缀
 * - US-4：构建元数据（提交 SHA / 构建时间）未注入时为 null，注入后生效；
 *   CI 注入空字符串（非 nullish）必须视为「未配置」——与 test-setup 的空串陷阱同源
 * - US-5：environment / uptime 供后台版本 API 直接使用
 */
import { describe, expect, it } from "bun:test";

import versionJson from "../../version.json";
import { APP_VERSION, getVersionInfo } from "./version";

/** 临时注入环境变量并执行回调，结束后还原（避免污染其他用例） */
function withEnv(vars: Record<string, string | undefined>, run: () => void): void {
  const backup: Array<[string, string | undefined]> = [];
  for (const [key, value] of Object.entries(vars)) {
    backup.push([key, process.env[key]]);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    run();
  } finally {
    for (const [key, value] of backup) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

describe("APP_VERSION（SSoT = version.json）", () => {
  it("取自 version.json，与配置文件严格一致", () => {
    expect(APP_VERSION).toBe(versionJson.version);
  });

  it("为纯数值三段 semver（裁定 #1：不带 v 前缀）", () => {
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });
});

describe("getVersionInfo（构建元数据）", () => {
  it("未注入 APP_COMMIT_SHA / APP_BUILD_TIME 时为 null", () => {
    withEnv({ APP_COMMIT_SHA: undefined, APP_BUILD_TIME: undefined }, () => {
      const info = getVersionInfo();
      expect(info.commitSha).toBeNull();
      expect(info.buildTime).toBeNull();
      expect(info.version).toBe(APP_VERSION);
    });
  });

  it("注入后原样返回", () => {
    withEnv({ APP_COMMIT_SHA: "abc1234def56", APP_BUILD_TIME: "2026-09-14T00:00:00.000Z" }, () => {
      const info = getVersionInfo();
      expect(info.commitSha).toBe("abc1234def56");
      expect(info.buildTime).toBe("2026-09-14T00:00:00.000Z");
    });
  });

  it("空字符串（CI 空 secret 注入）视为未配置", () => {
    withEnv({ APP_COMMIT_SHA: "", APP_BUILD_TIME: "" }, () => {
      const info = getVersionInfo();
      expect(info.commitSha).toBeNull();
      expect(info.buildTime).toBeNull();
    });
  });

  it("environment 取 NODE_ENV；uptime 为非负整数", () => {
    withEnv({ NODE_ENV: "test" }, () => {
      const info = getVersionInfo();
      expect(info.environment).toBe("test");
      expect(Number.isInteger(info.uptime)).toBe(true);
      expect(info.uptime).toBeGreaterThanOrEqual(0);
    });
  });
});
