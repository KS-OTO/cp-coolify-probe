/**
 * A12 列表字典断言：三语齐备、无空串、占位符三语一致。
 */
import { describe, expect, it } from "bun:test";

import adminViewContent from "./admin-view.content";

const content = adminViewContent.content;
const LOCALES = ["zh-CN", "zh-HK", "en"] as const;

/** 取占位符集合（`{name}`） */
const placeholders = (value: string): string[] => [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).toSorted();

describe("A12 列表三语字典", () => {
  it("命名域唯一且为列表页专用", () => {
    expect(adminViewContent.key).toBe(["admin", "app", "accounts"].join("-"));
  });

  it("每个节点三语齐备且非空", () => {
    const broken: string[] = [];
    for (const [key, node] of Object.entries(content)) {
      for (const locale of LOCALES) {
        const value = node.translation?.[locale];
        if (typeof value !== "string" || value.trim() === "") broken.push(`${key}:${locale}`);
      }
    }
    expect(broken).toEqual([]);
  });

  it("占位符三语一一对应（防替换后缺参数）", () => {
    const mismatched: string[] = [];
    for (const [key, node] of Object.entries(content)) {
      const base = placeholders(node.translation?.["zh-CN"] ?? "");
      for (const locale of ["zh-HK", "en"] as const) {
        const other = placeholders(node.translation?.[locale] ?? "");
        if (other.join(",") !== base.join(",")) mismatched.push(`${key}:${locale}`);
      }
    }
    expect(mismatched).toEqual([]);
  });

  it("列表页关键交互文案存在（搜索/筛选/空态/分页）", () => {
    for (const key of [
      "searchPlaceholder",
      "filterConsent",
      "filterPolicy",
      "clearFilters",
      "emptyTitle",
      "noResultTitle",
      "forbiddenTitle",
      "loadMore",
      "actionView",
    ]) {
      expect(content[key], `${key} 缺失`).toBeDefined();
    }
  });
});
