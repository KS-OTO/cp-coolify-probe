/**
 * A14 防护配置详情字典断言：三语齐备、占位符一致、区块文案存在。
 */
import { describe, expect, it } from "bun:test";

import policyDetailContent from "./policy-detail.content";

/** 文案节点形态 */
type Node = { translation?: Record<string, string> };

const LOCALES = ["zh-CN", "zh-HK", "en"] as const;

/** 取占位符集合（`{name}`） */
const placeholders = (value: string): string[] => [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).toSorted();

describe("A14 防护配置详情三语字典", () => {
  const content = policyDetailContent.content as unknown as Record<string, Node>;

  it("命名域为策略详情页专用", () => {
    expect(policyDetailContent.key).toBe(["admin", "policy", "detail"].join("-"));
  });

  it("每个节点三语齐备且非空", () => {
    const broken = Object.entries(content).flatMap(([key, node]) =>
      LOCALES.filter((locale) => {
        const value = node.translation?.[locale];
        return typeof value !== "string" || value.trim() === "";
      }).map((locale) => `${key}:${locale}`),
    );
    expect(broken).toEqual([]);
  });

  it("带占位符的文案三语占位符一致（防数字替换失败）", () => {
    const mismatched: string[] = [];
    for (const [key, node] of Object.entries(content)) {
      const base = placeholders(node.translation?.["zh-CN"] ?? "");
      if (base.length === 0) continue;
      for (const locale of ["zh-HK", "en"] as const) {
        const other = placeholders(node.translation?.[locale] ?? "");
        if (other.join(",") !== base.join(",")) mismatched.push(`${key}:${locale}`);
      }
    }
    expect(mismatched).toEqual([]);
  });

  it("五大区块、停用动作与条目筛选文案齐备", () => {
    for (const key of [
      "revisionHint",
      "entriesTitle",
      "networkTitle",
      "devicesTitle",
      "receiptsTitle",
      "deactivateAction",
      "deactivateDesc",
      "confirmNameLabel",
      "errConfirmMismatch",
      "errAlreadyArchived",
      "filterQ",
      "filterQPlaceholder",
      "filterQAction",
      "filterEntryType",
      "filterOrigin",
      "filterEnabled",
    ]) {
      expect(content[key], `${key} 缺失`).toBeDefined();
    }
  });
});
