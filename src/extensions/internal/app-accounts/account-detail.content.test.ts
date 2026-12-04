/**
 * A13 用户详情字典断言：三语齐备、tab 与状态文案存在、无空串。
 */
import { describe, expect, it } from "bun:test";

import accountDetailContent from "./account-detail.content";

/** 文案节点形态 */
type Node = { translation?: Record<string, string> };

const LOCALES = ["zh-CN", "zh-HK", "en"] as const;

describe("A13 详情三语字典", () => {
  const content = accountDetailContent.content as unknown as Record<string, Node>;

  it("命名域为详情页专用", () => {
    expect(accountDetailContent.key).toBe(["admin", "app", "account", "detail"].join("-"));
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

  it("五个 tab 与三态状态文案齐备", () => {
    for (const key of [
      "tabOverview",
      "tabPolicy",
      "tabDevices",
      "tabActivity",
      "tabLegacy",
      "statusActive",
      "statusSuspended",
      "statusRemoved",
      "roleMaster",
      "roleMember",
    ]) {
      expect(content[key], `${key} 缺失`).toBeDefined();
    }
  });

  it("写动作与危险提示文案齐备", () => {
    for (const key of [
      "actionUnbind",
      "actionForceLogout",
      "unbindTitle",
      "confirmNameLabel",
      "cancel",
      "confirm",
      "busy",
      "errConfirmMismatch",
    ]) {
      expect(content[key], `${key} 缺失`).toBeDefined();
    }
  });

  it("v1 规则文件列表与空态文案齐备", () => {
    for (const key of [
      "legacyFilesTitle",
      "legacyFilesEmpty",
      "legacyFilesNoBridge",
      "rfColName",
      "rfColSize",
      "rfColLines",
      "rfColUpdated",
      "rfColStatus",
    ]) {
      expect(content[key], `${key} 缺失`).toBeDefined();
    }
  });
});
