/**
 * 版本规划纯函数测试（`@see docs/requirements/version-management.md` §7.1 判定表）
 *
 * - US-1：普通合并 → patch 自动递增；无 tag 的首发 → 原样发布
 * - US-3：人工把 version.json 提前 → 原样发布（不叠加递增）；手动 bump 三态
 * - US-6：唯一性相关的拒绝分支（文件落后于 tag、目标低于当前版本）
 * - 幂等：HEAD 已被发布 tag 覆盖 → 跳过
 */
import { describe, expect, it } from "bun:test";

import {
  bumpVersion,
  compareVersions,
  formatVersion,
  parseVersion,
  planRelease,
  shouldCreateRelease,
} from "./version-plan";

describe("parseVersion（严格三段纯数值，裁定 #1：不带 v 前缀）", () => {
  it("解析合法版本", () => {
    expect(parseVersion("0.1.1")).toEqual({ major: 0, minor: 1, patch: 1 });
    expect(parseVersion("12.34.56")).toEqual({ major: 12, minor: 34, patch: 56 });
  });

  it("拒绝 v 前缀 / 段数不足 / 段数过多", () => {
    expect(parseVersion("v0.1.1")).toBeNull();
    expect(parseVersion("1.0")).toBeNull();
    expect(parseVersion("1.0.0.0")).toBeNull();
  });

  it("拒绝预发布 / 构建元数据 / 空串 / 前后空白", () => {
    expect(parseVersion("1.0.0-beta.1")).toBeNull();
    expect(parseVersion("1.0.0+build")).toBeNull();
    expect(parseVersion("")).toBeNull();
    expect(parseVersion(" 1.0.0")).toBeNull();
  });

  it("拒绝非数字段与负数", () => {
    expect(parseVersion("1.x.0")).toBeNull();
    expect(parseVersion("1.-1.0")).toBeNull();
    expect(parseVersion("1.0.-1")).toBeNull();
  });

  it("拒绝前导零（避免 01.0.0 与 1.0.0 被视作不同版本）", () => {
    expect(parseVersion("01.0.0")).toBeNull();
    expect(parseVersion("1.00.0")).toBeNull();
    expect(parseVersion("1.0.00")).toBeNull();
    expect(parseVersion("0.0.0")).toEqual({ major: 0, minor: 0, patch: 0 });
  });
});

describe("formatVersion / compareVersions / bumpVersion", () => {
  it("格式化回纯数值文本", () => {
    expect(formatVersion({ major: 1, minor: 2, patch: 3 })).toBe("1.2.3");
  });

  it("比较按 major → minor → patch 优先级", () => {
    expect(compareVersions(parseVersion("1.0.0")!, parseVersion("0.9.9")!)).toBe(1);
    expect(compareVersions(parseVersion("0.1.1")!, parseVersion("0.1.1")!)).toBe(0);
    expect(compareVersions(parseVersion("0.1.1")!, parseVersion("0.1.2")!)).toBe(-1);
    expect(compareVersions(parseVersion("0.9.0")!, parseVersion("0.10.0")!)).toBe(-1);
  });

  it("patch / minor / major 各自进位", () => {
    expect(formatVersion(bumpVersion(parseVersion("0.1.1")!, "patch"))).toBe("0.1.2");
    expect(formatVersion(bumpVersion(parseVersion("1.2.9")!, "minor"))).toBe("1.3.0");
    expect(formatVersion(bumpVersion(parseVersion("1.9.9")!, "major"))).toBe("2.0.0");
  });
});

describe("planRelease（判定表）", () => {
  it("US-1：文件版本等于最新 tag → patch 自动递增", () => {
    expect(planRelease({ fileVersion: "0.1.2", latestTag: "0.1.2", headTagged: false })).toMatchObject({
      kind: "release",
      version: "0.1.3",
      mode: "increment",
    });
  });

  it("US-1：无任何 tag 的首发 → 原样发布文件版本（裁定 #2：0.1.1 起步）", () => {
    expect(planRelease({ fileVersion: "0.1.1", latestTag: null, headTagged: false })).toMatchObject({
      kind: "release",
      version: "0.1.1",
      mode: "explicit",
    });
  });

  it("US-3：人工提前到高位版本 → 原样发布，不叠加递增", () => {
    expect(planRelease({ fileVersion: "0.2.0", latestTag: "0.1.4", headTagged: false })).toMatchObject({
      kind: "release",
      version: "0.2.0",
      mode: "explicit",
    });
    expect(planRelease({ fileVersion: "2.0.0", latestTag: "0.9.9", headTagged: false })).toMatchObject({
      version: "2.0.0",
      mode: "explicit",
    });
  });

  it("US-6：文件版本落后于最新 tag → 拒绝（非零退出语义）", () => {
    const decision = planRelease({ fileVersion: "0.1.1", latestTag: "0.1.3", headTagged: false });
    expect(decision.kind).toBe("invalid");
    expect(decision.kind === "invalid" ? decision.reason : "").toContain("落后");
  });

  it("文件版本非法 / tag 非法 → 拒绝", () => {
    expect(planRelease({ fileVersion: "v0.1.1", latestTag: "0.1.1", headTagged: false }).kind).toBe("invalid");
    expect(planRelease({ fileVersion: "0.1.1", latestTag: "release-0.1.1", headTagged: false }).kind).toBe("invalid");
  });

  it("幂等：HEAD 已被发布 tag 覆盖 → 跳过（重跑安全）", () => {
    expect(planRelease({ fileVersion: "0.1.3", latestTag: "0.1.3", headTagged: true })).toMatchObject({
      kind: "skip",
      version: "0.1.3",
    });
  });

  it("US-3：手动 bump 以最新 tag 为基线进位", () => {
    expect(
      planRelease({ fileVersion: "0.1.4", latestTag: "0.1.4", headTagged: false, requestedBump: "minor" }),
    ).toMatchObject({ kind: "release", version: "0.2.0", mode: "manual" });
    expect(
      planRelease({ fileVersion: "0.1.4", latestTag: "0.1.4", headTagged: false, requestedBump: "major" }),
    ).toMatchObject({ kind: "release", version: "1.0.0", mode: "manual" });
    expect(
      planRelease({ fileVersion: "0.1.4", latestTag: "0.1.4", headTagged: false, requestedBump: "patch" }),
    ).toMatchObject({ kind: "release", version: "0.1.5", mode: "manual" });
  });

  it("US-3：手动 bump 低于当前文件版本 → 拒绝（禁止版本回退）", () => {
    const decision = planRelease({
      fileVersion: "0.5.0",
      latestTag: "0.1.1",
      headTagged: false,
      requestedBump: "patch",
    });
    expect(decision.kind).toBe("invalid");
    expect(decision.kind === "invalid" ? decision.reason : "").toContain("低于");
  });

  it("手动 bump 在无 tag 时以文件版本为基线", () => {
    expect(
      planRelease({ fileVersion: "0.1.1", latestTag: null, headTagged: false, requestedBump: "minor" }),
    ).toMatchObject({
      kind: "release",
      version: "0.2.0",
      mode: "manual",
    });
  });
});

describe("shouldCreateRelease（Release 仅人工动作创建，issue #45 修正裁定）", () => {
  it("自动递增（increment）→ 不创建 Release", () => {
    const decision = planRelease({ fileVersion: "0.1.2", latestTag: "0.1.2", headTagged: false });
    expect(shouldCreateRelease(decision)).toBe(false);
  });

  it("人工提升版本（explicit）→ 创建 Release", () => {
    const decision = planRelease({ fileVersion: "0.2.0", latestTag: "0.1.4", headTagged: false });
    expect(shouldCreateRelease(decision)).toBe(true);
  });

  it("手动触发（manual）→ 创建 Release", () => {
    const decision = planRelease({
      fileVersion: "0.1.4",
      latestTag: "0.1.4",
      headTagged: false,
      requestedBump: "minor",
    });
    expect(shouldCreateRelease(decision)).toBe(true);
  });

  it("skip / invalid → 不创建 Release", () => {
    expect(shouldCreateRelease(planRelease({ fileVersion: "0.1.4", latestTag: "0.1.4", headTagged: true }))).toBe(
      false,
    );
    expect(shouldCreateRelease(planRelease({ fileVersion: "bad", latestTag: null, headTagged: false }))).toBe(false);
  });
});
